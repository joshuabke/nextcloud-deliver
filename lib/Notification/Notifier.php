<?php

declare(strict_types=1);

namespace OCA\Deliver\Notification;

use OCA\Deliver\AppInfo\Application;
use OCA\Deliver\Service\NotificationService;
use OCP\IL10N;
use OCP\IURLGenerator;
use OCP\L10N\IFactory;
use OCP\Notification\INotification;
use OCP\Notification\INotifier;
use OCP\Notification\UnknownNotificationException;

/** Turns Deliver's notifications into text, in the recipient's language */
class Notifier implements INotifier {
	public function __construct(
		private IFactory $l10n,
		private IURLGenerator $urls,
	) {
	}

	public function getID(): string {
		return Application::APP_ID;
	}

	public function getName(): string {
		return $this->l10n->get(Application::APP_ID)->t('Deliver');
	}

	public function prepare(INotification $notification, string $languageCode): INotification {
		if ($notification->getApp() !== Application::APP_ID) {
			throw new UnknownNotificationException();
		}
		$p = $notification->getSubjectParameters();
		$l = $this->l10n->get(Application::APP_ID, $languageCode);
		$where = ['{asset}' => $p['asset'], '{number}' => $p['number']];
		$subject = match ($notification->getSubject()) {
			NotificationService::COMMENT => $l->t('{author} commented on {asset}, Version {number}'),
			NotificationService::REPLY => $l->t('{author} replied on {asset}, Version {number}'),
			NotificationService::VERSION => $l->t('New Version {number} of {asset}'),
			NotificationService::AUTO_STACK => $l->t('{file} was stacked as Version {number} of {asset}, going by its name'),
			NotificationService::MISSING => $l->t('The file of {asset}, Version {number}, is missing'),
			NotificationService::OVERWRITTEN => $l->t('The file of {asset}, Version {number}, was overwritten under its Comments'),
			NotificationService::DUE_TOMORROW => $l->t('{asset} is due tomorrow'),
			NotificationService::DUE_TODAY => $l->t('{asset} is due today'),
			NotificationService::MENTION => $l->t('{author} mentioned you on {asset}, Version {number}'),
			NotificationService::APPROVED => $l->t('{author} approved {asset}, Version {number}'),
			NotificationService::CHANGES => $l->t('{author} requested changes on {asset}, Version {number}'),
			NotificationService::BROWSER_PASS => $l->t('{asset}, Version {number}, needs its Proxy made in a browser'),
			NotificationService::MEDIA_FAILED => ($p['what'] ?? '') === 'probe'
				? $l->t('{asset}, Version {number}, could not be read')
				: $l->t('Deliver could not make the {what} of {asset}, Version {number}'),
			default => throw new UnknownNotificationException(),
		};
		$notification->setParsedSubject(strtr($subject, $where + [
			'{author}' => $p['author'] ?? '',
			'{file}' => $p['file'] ?? '',
			'{what}' => self::kinds($l, $p['what'] ?? ''),
		]));
		if (($p['body'] ?? '') !== '') {
			$notification->setParsedMessage($p['body']);
		}
		if ($notification->getSubject() === NotificationService::MEDIA_FAILED) {
			$notification->setParsedMessage($l->t('Its Members and Reviewers hear of this Version once its derived media are made.'));
		}
		// An automatic stack is kept or undone where Version Stacks are managed: in the Project view;
		// a Comment, Reply or mention opens at that Comment (#394)
		$notification->setLink(match (true) {
			$notification->getSubject() === NotificationService::AUTO_STACK => $this->urls->linkToRouteAbsolute('deliver.page.indexproject', ['id' => $p['projectId']]),
			$notification->getObjectType() === 'comment' => $this->urls->linkToRouteAbsolute('deliver.page.indexversion', ['id' => $p['versionId'], 'comment' => $notification->getObjectId()]),
			default => $this->urls->linkToRouteAbsolute('deliver.page.indexversion', ['id' => $p['versionId']]),
		});
		$notification->setIcon($this->urls->getAbsoluteURL($this->urls->imagePath(Application::APP_ID, 'app-dark.svg')));
		return $notification;
	}

	/** @param string $kinds a comma list of 'proxy', 'thumbs' and 'waveform' */
	private static function kinds(IL10N $l, string $kinds): string {
		$names = array_map(static fn (string $kind) => match ($kind) {
			'proxy' => $l->t('Proxy'),
			'thumbs' => $l->t('Thumbnail Strip'),
			'waveform' => $l->t('Waveform'),
			default => $kind,
		}, array_values(array_filter(explode(',', $kinds))));
		$last = array_pop($names);
		return $names === [] ? (string)$last : $l->t('%1$s and %2$s', [implode(', ', $names), (string)$last]);
	}
}
