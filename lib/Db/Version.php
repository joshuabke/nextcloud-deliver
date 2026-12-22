<?php

declare(strict_types=1);

namespace OCA\Deliver\Db;

use OCP\AppFramework\Db\Entity;

/**
 * One file as one iteration of an Asset. Media metadata counts Frames: the
 * frame rate is a fraction, start timecode and duration are Frame counts.
 *
 * @method ?int getProjectId()
 * @method void setProjectId(?int $projectId)
 * @method int getAssetId()
 * @method void setAssetId(int $assetId)
 * @method int getFileId()
 * @method void setFileId(int $fileId)
 * @method int getNumber()
 * @method void setNumber(int $number)
 * @method string getName()
 * @method void setName(string $name)
 * @method ?int getFpsNum()
 * @method ?int getFpsDen()
 * @method void setHasVideo(bool $hasVideo)
 * @method ?bool getHasVideo()
 * @method void setHasAudio(bool $hasAudio)
 * @method ?bool getHasAudio()
 * @method void setFpsNum(?int $fpsNum)
 * @method void setFpsDen(?int $fpsDen)
 * @method void setWidth(?int $width)
 * @method void setHeight(?int $height)
 * @method ?int getWidth()
 * @method ?int getHeight()
 * @method void setDurationFrames(?int $durationFrames)
 * @method ?int getDurationFrames()
 * @method void setStartFrame(?int $startFrame)
 * @method ?int getStartFrame()
 * @method void setDropFrame(bool $dropFrame)
 * @method ?bool getDropFrame()
 * @method string getProxyState()
 * @method void setProxyState(string $proxyState)
 * @method ?bool getProxyHandedIn()
 * @method void setProxyHandedIn(bool $proxyHandedIn)
 * @method ?bool getProxyOutdated()
 * @method void setProxyOutdated(bool $proxyOutdated)
 * @method ?bool getScrubOutdated()
 * @method void setScrubOutdated(bool $scrubOutdated)
 * @method ?string getBrowserPassTold()
 * @method void setBrowserPassTold(?string $browserPassTold)
 * @method string getThumbsState()
 * @method void setThumbsState(string $thumbsState)
 * @method string getScrubState()
 * @method void setScrubState(string $scrubState)
 * @method string getWaveformState()
 * @method void setWaveformState(string $waveformState)
 * @method ?string getDerivedError()
 * @method void setDerivedError(?string $derivedError)
 * @method ?bool getPlayable()
 * @method void setPlayable(?bool $playable)
 * @method ?bool getAutoStacked()
 * @method void setAutoStacked(bool $autoStacked)
 * @method string getState()
 * @method void setState(string $state)
 * @method ?string getDeliveredBy()
 * @method void setDeliveredBy(?string $deliveredBy)
 * @method ?int getOverwrittenAt()
 * @method void setOverwrittenAt(?int $overwrittenAt)
 * @method ?int getFileGoneAt()
 * @method void setFileGoneAt(?int $fileGoneAt)
 * @method ?int getToldAt()
 * @method void setToldAt(?int $toldAt)
 * @method ?int getPassAt()
 * @method void setPassAt(?int $passAt)
 * @method ?int getPosterFrame()
 * @method void setPosterFrame(?int $posterFrame)
 * @method ?int getPosterAt()
 * @method void setPosterAt(?int $posterAt)
 * @method ?string getFailureTold()
 * @method void setFailureTold(?string $failureTold)
 * @method int getCreatedAt()
 * @method void setCreatedAt(int $createdAt)
 * @method ?int getSourceId()
 * @method void setSourceId(?int $sourceId)
 */
class Version extends Entity {
	public const STATE_READY = 'ready';
	public const STATE_MISSING = 'missing';

	/** The Asset's Project, copied for queries by Project */
	protected ?int $projectId = null;
	protected int $assetId = 0;
	protected int $fileId = 0;
	protected ?int $number = null;
	/** Filename at the last scan, so a Missing Version still has a name */
	protected ?string $name = null;
	protected ?int $fpsNum = null;
	protected ?int $fpsDen = null;
	protected ?bool $dropFrame = false;
	protected ?int $startFrame = null;
	protected ?int $durationFrames = null;
	protected ?int $width = null;
	protected ?int $height = null;
	protected ?bool $hasVideo = false;
	protected ?bool $hasAudio = false;
	/** The account whose request wrote the file or enabled it for review; null when nobody's did */
	protected ?string $deliveredBy = null;
	protected string $state = self::STATE_READY;
	/** Whether browsers play the original; null until ffprobe has looked */
	protected ?bool $playable = null;
	/** Set when the filename convention stacked this Version, so a Member can undo it */
	protected ?bool $autoStacked = null;
	protected string $proxyState = 'none';
	/** Whether its Proxy came in through the API, from a browser or made by hand, not from ffmpeg (ADR 0020) */
	protected ?bool $proxyHandedIn = null;
	/** Whether a browser made its Proxy with an earlier Deliver, so that it may show the next picture on a Frame (Outdated Proxy); null where nobody looked */
	protected ?bool $proxyOutdated = null;
	/** The same of its Scrub Proxy, which came out of the same pass */
	protected ?bool $scrubOutdated = null;
	/** The modification time and size ("mtime:size") of the file the Managers were told a browser has to make its Proxy of (ADR 0019), so that they hear once per content */
	protected ?string $browserPassTold = null;
	protected string $thumbsState = 'none';
	protected string $waveformState = 'none';
	protected string $scrubState = 'none';
	protected ?string $derivedError = null;
	/** When its file was last overwritten under Comments; Comments made before are marked (ADR 0018) */
	protected ?int $overwrittenAt = null;
	/** When its file was found deleted for good while its Project was deleted or archived: the Version stays, Missing, until a Member removes it or the Project goes for good (ADRs 0015, 0024) */
	protected ?int $fileGoneAt = null;
	protected int $createdAt = 0;
	/** When its Members and Reviewers were told of it, once its derived media were made (story 201); null until then */
	protected ?int $toldAt = null;
	/** The modification time and size ("mtime:size") of the file its Managers were last told the derived media of failed, so that they hear once per content */
	protected ?string $failureTold = null;
	/** The Frame its Poster Frame was taken at, picked by a Member with Manage; null for none (#391) */
	protected ?int $posterFrame = null;
	/** When its Poster Frame was set, which the picture's URL carries; null for none */
	protected ?int $posterAt = null;
	/** Without ffmpeg: when its original was read or a browser's pass at it last reported, from which a browser has two minutes to bring what it makes (story 201) */
	protected ?int $passAt = null;
	/** The Version this one is an Excerpt of, its Source (ADR 0026); null for none */
	protected ?int $sourceId = null;

	public function __construct() {
		$this->addType('projectId', 'integer');
		$this->addType('assetId', 'integer');
		$this->addType('fileId', 'integer');
		$this->addType('number', 'integer');
		$this->addType('fpsNum', 'integer');
		$this->addType('fpsDen', 'integer');
		$this->addType('dropFrame', 'boolean');
		$this->addType('autoStacked', 'boolean');
		$this->addType('playable', 'boolean');
		$this->addType('proxyHandedIn', 'boolean');
		$this->addType('proxyOutdated', 'boolean');
		$this->addType('scrubOutdated', 'boolean');
		$this->addType('startFrame', 'integer');
		$this->addType('durationFrames', 'integer');
		$this->addType('width', 'integer');
		$this->addType('height', 'integer');
		$this->addType('hasVideo', 'boolean');
		$this->addType('hasAudio', 'boolean');
		$this->addType('overwrittenAt', 'integer');
		$this->addType('fileGoneAt', 'integer');
		$this->addType('createdAt', 'integer');
		$this->addType('toldAt', 'integer');
		$this->addType('passAt', 'integer');
		$this->addType('posterFrame', 'integer');
		$this->addType('posterAt', 'integer');
		$this->addType('sourceId', 'integer');
	}
}
