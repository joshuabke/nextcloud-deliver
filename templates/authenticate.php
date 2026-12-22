<?php
declare(strict_types=1);

/** @var array{title: string, label: string, submit: string, wrong: ?string, requesttoken: string} $_ */
\OCP\Util::addStyle('core', 'guest');
?>
<style>
	/* .wrapper is as wide as a phone; the box keeps a distance to its edges */
	.deliver-authenticate {
		box-sizing: border-box;
		width: min(400px, 100% - 8 * var(--default-grid-baseline));
		padding: calc(6 * var(--default-grid-baseline));
	}
	.deliver-authenticate form {
		display: flex;
		flex-direction: column;
	}
	.deliver-authenticate h2 {
		margin-bottom: calc(5 * var(--default-grid-baseline));
		text-wrap: balance;
	}
	.deliver-authenticate__wrong {
		margin-bottom: calc(4 * var(--default-grid-baseline));
		padding: calc(2 * var(--default-grid-baseline)) calc(3 * var(--default-grid-baseline));
		border-radius: var(--border-radius-element);
		background-color: var(--color-error);
		color: var(--color-error-text);
	}
	.deliver-authenticate label {
		margin-bottom: var(--default-grid-baseline);
		text-align: start;
	}
	.deliver-authenticate input[type=password],
	.deliver-authenticate button {
		box-sizing: border-box;
		width: 100%;
		min-height: var(--default-clickable-area);
		margin: 0;
	}
	.deliver-authenticate input[type=password] {
		margin-bottom: calc(4 * var(--default-grid-baseline));
		/* Safari on an iPhone zooms the page in on a field with smaller text */
		font-size: 16px;
	}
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
			<p class="deliver-authenticate__wrong" role="alert"><?php p($_['wrong']); ?></p>
		<?php endif; ?>
		<label for="deliver-password"><?php p($_['label']); ?></label>
		<input type="password" id="deliver-password" name="password" autocomplete="current-password" required autofocus>
		<input type="hidden" name="requesttoken" value="<?php p($_['requesttoken']); ?>">
		<button type="submit" class="primary"><?php p($_['submit']); ?></button>
	</form>
</div>
