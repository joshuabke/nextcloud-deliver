import { showWarning } from '@nextcloud/dialogs'
import { t } from './lib/l10n.js'

/**
 * Says which files stayed where they were to go to the trash with their Project.
 *
 * @param {{kept: string[]}} answer - the server's
 */
export function tellKept({ kept }) {
	if (kept.length) {
		showWarning(t('deliver', 'Not moved to the trash: {files}', { files: kept.join(', ') }))
	}
}
