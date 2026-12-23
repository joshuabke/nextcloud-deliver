import { t } from './l10n.js'

// The client's copy of the server's Grant rules (ADR 0016): None has no Share
// or Approve, View has no Approve, and a Member cannot give a switch they lack.

/**
 * @param {{level: string, share: boolean, approve: boolean}} next - a Member's level and switches as asked for
 * @return {{level: string, share: boolean, approve: boolean}} the same with the switches the level cannot carry off
 */
export function clampSwitches(next) {
	const clamped = { ...next }
	if (clamped.level === 'none') {
		clamped.share = false
	}
	if (clamped.level === 'none' || clamped.level === 'view') {
		clamped.approve = false
	}
	return clamped
}

/**
 * What a Member with Manage may give in a Project: what they have themselves,
 * and both switches where nobody owns the Project, as in a group folder, for no
 * owner could give them there. The server says so, as the list leaves an owner
 * out who opens none of its files, such as with the folder in the trash.
 *
 * @param {{owned: boolean, access: {level: string, share: boolean, approve: boolean}}} project - the Project, with what the viewing Member has
 * @return {{level: string, share: boolean, approve: boolean}} what they may give
 */
export function givable({ owned, access }) {
	return owned ? access : { ...access, share: true, approve: true }
}

/**
 * @param {{owner?: boolean, canShare: boolean, level: string, share: boolean}} member - a row
 * @param {{share: boolean}} mine - what the viewing Member may give
 * @return {string|null} why the row's Share switch cannot be changed, if it cannot
 */
export function shareLocked(member, mine) {
	if (member.owner) {
		return t('deliver', 'The owner of a Project keeps Manage, Share and Approve.')
	}
	if (!member.canShare) {
		return t('deliver', 'Their share in Files does not allow resharing.')
	}
	if (member.level === 'none') {
		return t('deliver', 'They do not see the Project.')
	}
	if (!member.share && !mine.share) {
		return t('deliver', 'You cannot give what you do not have yourself.')
	}
	return null
}

/**
 * @param {{owner?: boolean, level: string, approve: boolean}} member - a row
 * @param {{approve: boolean}} mine - what the viewing Member may give
 * @return {string|null} why the row's Approve switch cannot be changed, if it cannot
 */
export function approveLocked(member, mine) {
	if (member.owner) {
		return t('deliver', 'The owner of a Project keeps Manage, Share and Approve.')
	}
	if (member.level === 'none' || member.level === 'view') {
		return t('deliver', 'Approving needs Comment or Manage.')
	}
	if (!member.approve && !mine.approve) {
		return t('deliver', 'You cannot give what you do not have yourself.')
	}
	return null
}

/**
 * @param {{type: string, id: string}} member - a row with something set for it
 * @param {{share: boolean, approve: boolean}} mine - what the viewing Member may give
 * @param {Array<{type: string, id: string, stored: ?{share: boolean}}>} members - the listed rows
 * @return {string|null} why they cannot take back what was set for the row, if they cannot
 */
export function resetLocked(member, mine, members) {
	if (!mine.approve) {
		return t('deliver', 'You need Approve yourself to reset this, as Files may give it. Set a level and the switches instead.')
	}
	const other = (each) => each.type === 'group' && !(member.type === 'group' && member.id === each.id)
	if (!mine.share && members.some((each) => other(each) && each.stored?.share)) {
		return t('deliver', 'You need Share yourself to reset this, as a group here has it. Set a level and the switches instead.')
	}
	return null
}

/**
 * @param {Array<{type: string, id: string, reaches: boolean}>} members - the listed rows
 * @param {{type: string, id: string, reaches: boolean}} saved - the row after a reset
 * @return {Array} the rows with that one replaced, or gone when it no longer reaches the Project: only its entry kept it listed
 */
export function afterReset(members, saved) {
	const same = (each) => each.type === saved.type && each.id === saved.id
	return saved.reaches ? members.map((each) => same(each) ? saved : each) : members.filter((each) => !same(each))
}
