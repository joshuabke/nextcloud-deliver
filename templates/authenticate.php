<?php
declare(strict_types=1);

/** @var array{title: string, label: string, submit: string, wrong: ?string, requesttoken: string} $_ */
\OCP\Util::addStyle('core', 'guest');
?>
<style>
	/* core's guest.css gives these fields no visible focus; keyboard users need to see where they are */
	.deliver-authenticate input:focus-visible,
	.deliver-authenticate button:focus-visible {
		outline: 2px solid var(--color-main-text);
		outline-offset: 2px;
	}
</style>
<div class="guest-box deliver-authenticate">
	<form method="post">
		<h2><?php p($_['title']); ?></h2>
		<?php if ($_['wrong'] !== null): ?>
			<p class="warning" role="alert"><?php p($_['wrong']); ?></p>
		<?php endif; ?>
		<label for="deliver-password"><?php p($_['label']); ?></label>
		<input type="password" id="deliver-password" name="password" autocomplete="current-password" required autofocus>
		<input type="hidden" name="requesttoken" value="<?php p($_['requesttoken']); ?>">
		<button type="submit" class="primary"><?php p($_['submit']); ?></button>
	</form>
</div>
