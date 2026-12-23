<?php

declare(strict_types=1);

namespace OCA\Deliver\Db;

use OCP\AppFramework\Db\DoesNotExistException;
use OCP\AppFramework\Db\QBMapper;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\Files\Folder;
use OCP\Files\Node;
use OCP\IDBConnection;

/** @template-extends QBMapper<Project> */
class ProjectMapper extends QBMapper {
	public function __construct(IDBConnection $db) {
		parent::__construct($db, 'deliver_projects', Project::class);
	}

	/** @return Project[] */
	public function findAll(): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())->orderBy('created_at', 'DESC');
		return $this->findEntities($qb);
	}

	/** @throws DoesNotExistException */
	public function find(int $id): Project {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->eq('id', $qb->createNamedParameter($id)));
		return $this->findEntity($qb);
	}

	/**
	 * Projects whose name, or their folder's name in Files, holds the text,
	 * the newest first; not Deleted Projects (ADR 0015). Who may see them is
	 * the caller's to decide.
	 *
	 * @return list<Project>
	 */
	public function search(string $text, int $limit, int $offset): array {
		$qb = $this->db->getQueryBuilder();
		$like = $qb->createNamedParameter('%' . $this->db->escapeLikeParameter($text) . '%');
		$qb->select('p.*')->from($this->getTableName(), 'p')
			->leftJoin('p', 'filecache', 'f', $qb->expr()->eq('f.fileid', 'p.folder_id'))
			->where($qb->expr()->isNull('p.deleted_at'))
			->andWhere($qb->expr()->orX($qb->expr()->iLike('p.name', $like), $qb->expr()->iLike('f.name', $like)))
			->orderBy('p.created_at', 'DESC')
			->addOrderBy('p.id', 'DESC')
			->setFirstResult($offset)
			->setMaxResults($limit);
		return $this->findEntities($qb);
	}

	/** @return Project[] the Deleted Projects, the longest deleted first */
	public function findDeleted(): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->isNotNull('deleted_at'))
			->orderBy('deleted_at');
		return $this->findEntities($qb);
	}

	/** @return Project[] the Archived Projects */
	public function findArchived(): array {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->isNotNull('archived_at'));
		return $this->findEntities($qb);
	}

	/** Whether the Project is a Deleted Project; a Project deleted for good is none */
	public function isDeleted(?int $id): bool {
		return $this->has($id, 'deleted_at');
	}

	/** Whether the Project is an Archived Project, which may be deleted meanwhile */
	public function isArchived(?int $id): bool {
		return $this->has($id, 'archived_at');
	}

	/** Whether the Project is deleted or archived (Project::isClosed) */
	public function isClosed(?int $id): bool {
		return $this->isDeleted($id) || $this->isArchived($id);
	}

	private function has(?int $id, string $column): bool {
		if ($id === null) {
			return false;
		}
		$qb = $this->db->getQueryBuilder();
		$qb->select('id')->from($this->getTableName())
			->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)))
			->andWhere($qb->expr()->isNotNull($column));
		$result = $qb->executeQuery();
		$found = $result->fetchOne() !== false;
		$result->closeCursor();
		return $found;
	}

	public function findByFolderId(int $folderId): ?Project {
		$qb = $this->db->getQueryBuilder();
		$qb->select('*')->from($this->getTableName())
			->where($qb->expr()->eq('folder_id', $qb->createNamedParameter($folderId)));
		try {
			return $this->findEntity($qb);
		} catch (DoesNotExistException) {
			return null;
		}
	}

	/**
	 * The Projects something in Files belongs to, given as Nextcloud's
	 * file cache has it: those whose folder it is or holds, and those it only
	 * holds files of; also any other Project somebody keeps without its files
	 * (Project::keepers()).
	 *
	 * @return list<array{Project, bool}> with whether it is or holds the folder
	 */
	public function findWithin(int $storageId, string $path): array {
		$within = fn (IQueryBuilder $qb) => $qb->expr()->andX(
			$qb->expr()->eq('f.storage', $qb->createNamedParameter($storageId, IQueryBuilder::PARAM_INT)),
			$qb->expr()->orX(
				$qb->expr()->eq('f.path', $qb->createNamedParameter($path)),
				$qb->expr()->like('f.path', $qb->createNamedParameter($this->db->escapeLikeParameter($path) . '/%')),
			),
		);
		$found = [];
		$qb = $this->db->getQueryBuilder();
		$qb->select('p.*')->from($this->getTableName(), 'p')
			->innerJoin('p', 'filecache', 'f', $qb->expr()->eq('f.fileid', 'p.folder_id'))
			->where($within($qb));
		foreach ($this->findEntities($qb) as $project) {
			$found[$project->getId()] = [$project, true];
		}
		$qb = $this->db->getQueryBuilder();
		$ids = $qb->selectDistinct('p.id')->from($this->getTableName(), 'p')
			->innerJoin('p', 'deliver_versions', 'v', $qb->expr()->eq('v.project_id', 'p.id'))
			->innerJoin('v', 'filecache', 'f', $qb->expr()->eq('f.fileid', 'v.file_id'))
			->where($within($qb))
			// One without a folder is somebody's own, unless nobody has it since its folder is gone
			->andWhere($qb->expr()->orX($qb->expr()->isNotNull('p.folder_id'), $qb->expr()->emptyString('p.owner_uid'), $qb->expr()->isNotNull('p.archived_keepers')))
			->executeQuery()->fetchAll();
		foreach (array_map('intval', array_column($ids, 'id')) as $id) {
			$found[$id] ??= [$this->find($id), false];
		}
		return array_values($found);
	}

	/** The nearest Project at or above a node: the node itself when it is a folder, else from its folder up */
	public function findAbove(Node $node): ?Project {
		for ($folder = $node instanceof Folder ? $node : $node->getParent(); $folder instanceof Folder; $folder = $folder->getParent()) {
			$project = $this->findByFolderId($folder->getId());
			if ($project !== null || $folder->getPath() === '' || $folder->getPath() === '/') {
				return $project;
			}
		}
		return null;
	}
}
