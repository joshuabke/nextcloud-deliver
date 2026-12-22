<script setup>
import backIcon from '@mdi/svg/svg/arrow-left.svg?raw'
import calendarIcon from '@mdi/svg/svg/calendar-clock.svg?raw'
import checkIcon from '@mdi/svg/svg/check.svg?raw'
import moreIcon from '@mdi/svg/svg/chevron-right.svg?raw'
import commentIcon from '@mdi/svg/svg/comment-outline.svg?raw'
import renameIcon from '@mdi/svg/svg/pencil-outline.svg?raw'
import { useIsMobile } from '@nextcloud/vue/composables/useIsMobile'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcDateTime from '@nextcloud/vue/components/NcDateTime'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import BottomSheet from './BottomSheet.vue'
import DueDate from './DueDate.vue'
import MediaStill from './MediaStill.vue'
import NameText from './NameText.vue'
import PersonAvatar from './PersonAvatar.vue'
import { errorMessage } from '../api.js'
import { t } from '../lib/l10n.js'
import { extensionOf } from '../lib/media.js'
import { groupItems } from '../lib/menu.js'

const props = defineProps({
	/** Where the right click was, in viewport pixels */
	x: { type: Number, required: true },
	y: { type: Number, required: true },
	/**
	 * [{ label, icon, action or href (download: a filename to save it under), danger, disabled, group: where a phone begins a new group,
	 * description: a line under the label, checked: a choice's mark (true or false; with keepOpen an on/off that leaves the menu open),
	 * key: where two labels may be alike, author: whose avatar a sheet shows in place of an icon, caption: a heading a sheet shows over a group it begins,
	 * items: entries of their own, which the menu shows in its place with a way back (#310) }]
	 */
	items: { type: Array, required: true },
	/** A heading above the entries, saying what they act on */
	title: { type: String, default: null },
	/**
	 * What a phone shows above the entries: { name, icon, line, timestamp, fileId and scrubUrl for a still, comments, runtime },
	 * with rename(name) for a pencil at the still and due: { value, set(date or null) } for a calendar (#342); both reject with what went wrong
	 */
	head: { type: Object, default: null },
})

const emit = defineEmits(['close'])

const menu = ref(null)
/** On a phone the menu is a sheet from below, with what it acts on above its entries (#301); decided once, as it opens */
const sheet = useIsMobile().value
/** The entry whose own entries are shown in place of the menu's, by its key, so that a menu redrawn meanwhile keeps it open (#310) */
const openKey = ref(null)
const keyOf = (item) => item.key ?? item.label
const submenu = computed(() => openKey.value === null ? null : props.items.find((item) => item.items && keyOf(item) === openKey.value) ?? null)
const back = { label: t('deliver', 'Back'), icon: backIcon, key: 'deliver-menu-back', back: true }
/** Inside an entry's own entries, the way back comes first, in a group of its own */
const groups = computed(() => submenu.value ? [[back], ...groupItems(submenu.value.items)] : groupItems(props.items))
/** The entries in the order the keys walk them, as shown */
const shownItems = computed(() => groups.value.flat())
/** Ids for the lines under labels, which describe an entry without being its name */
const uid = useId()
/**
 * @param {object} item - an entry with a line under its label
 * @return {string} the id of that line
 */
const descriptionId = (item) => uid + '-' + shownItems.value.indexOf(item)
const shownTitle = computed(() => submenu.value ? submenu.value.label.replace(/\s*…$/, '') : props.title)

/**
 * @param {object} item - an entry
 * @return {string} its role: a plain entry, one choice of several, or an on/off
 */
function roleOf(item) {
	return item.checked === undefined ? 'menuitem' : item.keepOpen ? 'menuitemcheckbox' : 'menuitemradio'
}
const left = ref(props.x)
const top = ref(props.y)

/** The name in the head while it is being renamed there */
const editing = ref(false)
const newName = ref('')
const field = ref(null)
/** The pencil and the calendar, which take the focus back from the field they opened, so Escape still closes the sheet */
const pencil = ref(null)
const calendar = ref(null)
/** The name just saved, shown until the head brings it */
const renamed = ref(null)
/** While a new name is being saved; the field stays meanwhile */
const saving = ref(false)
/** The save under way, which a tapped entry waits for */
let pending = null
/** Whether the Due Date's field is open in the head */
const picking = ref(false)
/** What went wrong in the head */
const fault = ref(null)
const shownName = computed(() => renamed.value ?? props.head?.name)
const extension = computed(() => extensionOf(props.head?.name ?? ''))
const keepsExtension = computed(() => extensionOf(newName.value.trim()) === extension.value)
watch(() => props.head?.name, () => {
	renamed.value = null
})

/** The name becomes the field, its part before the extension selected, as Files does it */
async function startRename() {
	newName.value = shownName.value
	fault.value = null
	picking.value = false
	editing.value = true
	await nextTick()
	const dot = newName.value.lastIndexOf('.')
	field.value.focus()
	field.value.setSelectionRange(0, dot > 0 ? dot : newName.value.length)
}

/**
 * Enter, the check and a tap on something else in the sheet save the name; a
 * new extension is refused, the field kept with its text, however it is left.
 * Closing the sheet saves nothing, as it does nothing else (story 185).
 *
 * @param {boolean} leaving - the focus went to something else in the sheet
 * @return {Promise<boolean>} whether the field is done with, saved or unchanged
 */
function saveName(leaving) {
	if (!editing.value) {
		return Promise.resolve(true)
	}
	if (!keepsExtension.value) {
		return Promise.resolve(false)
	}
	pending ??= storeName(leaving).finally(() => {
		pending = null
	})
	return pending
}

/**
 * @param {boolean} leaving - the focus went to something else in the sheet
 * @return {Promise<boolean>} whether it was saved, or needed no saving
 */
async function storeName(leaving) {
	const name = newName.value.trim()
	saving.value = true
	fault.value = null
	try {
		if (keepsExtension.value && name && name !== shownName.value) {
			await props.head.rename(name)
			renamed.value = name
		} else {
			// The field stays until the tap that left it has landed, so the entry under the finger does not move away
			await new Promise((resolve) => setTimeout(resolve))
		}
		editing.value = false
		if (!leaving) {
			focusAfter(pencil)
		}
		return true
	} catch (e) {
		// The field stays, with what went wrong under it
		fault.value = errorMessage(e)
		return false
	} finally {
		saving.value = false
	}
}

/**
 * Leaving the field for something else in the sheet saves it; for nothing
 * (a phone's keyboard put away, a tap on the strip, the sheet going) it waits
 *
 * @param {FocusEvent} event - the field lost the focus
 */
function leaveField(event) {
	const to = event.relatedTarget
	if (to && event.target.closest('[role=dialog]')?.contains(to) && !event.target.form?.contains(to)) {
		saveName(true)
	}
}

/**
 * A tap on anything else in the sheet saves the name, on its click: iOS moves no
 * focus to a tapped link or button, so the field's blur says nothing there, and
 * the click has landed on its target, so an entry still does its own
 *
 * @param {MouseEvent} event - a click in the head or on an entry
 */
function tapInSheet(event) {
	if (editing.value && !event.target.closest('.deliver-menu-sheet__rename')) {
		saveName(true)
	}
}

/** Escape leaves the name as it was, and the sheet open */
function cancelRename() {
	editing.value = false
	focusAfter(pencil)
}

/**
 * @param {import('vue').Ref<HTMLElement>} button - where the focus goes once the field has gone
 */
async function focusAfter(button) {
	await nextTick()
	button.value?.focus()
}

/**
 * @param {string} value - the date field's day, empty where its own picker cleared it
 */
function pickDay(value) {
	if (value || props.head.due.value) {
		setDue(value || null)
	}
}

/**
 * @param {string|null} value - the new Due Date, or null to clear it
 */
async function setDue(value) {
	picking.value = false
	fault.value = null
	focusAfter(calendar)
	try {
		await props.head.due.set(value)
	} catch (e) {
		fault.value = errorMessage(e)
	}
}

/**
 * An entry tapped while the name is a field only saves it, and the sheet
 * stays for a fresh tap on the entry as the head's change left it (Download
 * by the new name): a file picker or a download needs the leave a tap gives,
 * which the wait for the server would spend. Refused, the field stays with
 * what went wrong.
 *
 * @param {MouseEvent} event - the click on the entry
 * @param {object} item - the entry
 */
function onEntry(event, item) {
	if (editing.value) {
		event.preventDefault()
		saveName(true)
		return
	}
	if (item.href) {
		emit('close')
	} else {
		event.preventDefault()
		if (!item.disabled) {
			choose(item)
		}
	}
}

/**
 * @param {object} item - the chosen entry
 */
function choose(item) {
	if (item.back || item.items) {
		openKey.value = item.back ? null : keyOf(item)
		settle()
		return
	}
	if (!item.keepOpen) {
		emit('close')
	}
	item.action?.()
}

/**
 * Arrow keys walk the entries, Escape and Tab leave
 *
 * @param {KeyboardEvent} event - the key
 */
function onKey(event) {
	const entries = [...menu.value.querySelectorAll('[role^=menuitem]')]
	const index = entries.indexOf(document.activeElement)
	if (sheet && (event.key === 'Escape' || event.key === 'Tab')) {
		// The sheet closes on Escape and keeps Tab inside
		return
	}
	const entry = shownItems.value[index]
	if (!sheet && submenu.value && (event.key === 'Escape' || event.key === 'ArrowLeft')) {
		event.preventDefault()
		choose(back)
	} else if (!sheet && event.key === 'ArrowRight' && entry?.items) {
		event.preventDefault()
		choose(entry)
	} else if (event.key === 'Escape' || event.key === 'Tab') {
		event.preventDefault()
		emit('close')
	} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
		event.preventDefault()
		const step = event.key === 'ArrowDown' ? 1 : -1
		entries[(index + step + entries.length) % entries.length]?.focus()
	}
}

/**
 * @param {PointerEvent} event - a click anywhere
 */
function onOutside(event) {
	if (!menu.value?.contains(event.target)) {
		swallowClick()
		emit('close')
	}
}

/**
 * The press outside only closes the menu: the click that follows it reaches
 * neither the card under it nor the button that opened the menu (#298). No
 * click follows a scroll, so the next press ends the wait.
 */
function swallowClick() {
	/** @param {MouseEvent} event - the click after the press */
	function swallow(event) {
		event.preventDefault()
		event.stopPropagation()
		done()
	}
	/** Stops waiting for the click */
	function done() {
		document.removeEventListener('click', swallow, true)
		document.removeEventListener('pointerdown', done, true)
		document.removeEventListener('pointercancel', done, true)
	}
	document.addEventListener('click', swallow, true)
	// Not called for the press under way: listeners added while an event is dispatched wait for the next one.
	// A press that becomes a scroll is cancelled and has no click
	document.addEventListener('pointerdown', done, true)
	document.addEventListener('pointercancel', done, true)
}

/** Keeps the menu inside the window, where it was opened, and puts the focus on its first entry */
async function place() {
	await nextTick()
	// Closed meanwhile
	if (!menu.value) {
		return
	}
	const { width, height } = menu.value.getBoundingClientRect()
	const { innerWidth, innerHeight } = window
	// Right of and below the point, else left of it
	let x = props.x + width + 8 <= innerWidth ? props.x : Math.max(8, props.x - width)
	let y = props.y
	if (y + height + 8 > innerHeight) {
		// Moved up, it goes left of the point too where there is room, so that the ⋯ it opened below stays clear to close it
		y = Math.max(8, innerHeight - height - 8)
		x = props.x - width - 4 >= 8 ? props.x - width - 4 : x
	}
	left.value = x
	top.value = y
	menu.value.querySelector('[role^=menuitem]')?.focus()
}

/** After the entries changed for those of an entry, or back: placed anew on a desktop, the focus on the first on a phone too */
async function settle() {
	if (sheet) {
		await nextTick()
		menu.value?.querySelector('[role^=menuitem]')?.focus()
	} else {
		await place()
	}
}

// An entry that goes while the menu is open, as once a check is through, takes the focus with it, and the keys would reach the menu no more
watch(() => props.items, async () => {
	const focused = menu.value?.contains(document.activeElement)
	await nextTick()
	if (focused && !menu.value?.contains(document.activeElement)) {
		menu.value?.querySelector('[role^=menuitem]')?.focus()
	}
	if (menu.value && !sheet) {
		// Grown past the edge of the window, it moves back in, no further
		const { width, height } = menu.value.getBoundingClientRect()
		left.value = Math.max(8, Math.min(left.value, window.innerWidth - width - 8))
		top.value = Math.max(8, Math.min(top.value, window.innerHeight - height - 8))
	}
})

onMounted(async () => {
	if (sheet) {
		return
	}
	await place()
	document.addEventListener('pointerdown', onOutside, true)
	window.addEventListener('blur', close)
	window.addEventListener('resize', close)
})
onBeforeUnmount(() => {
	document.removeEventListener('pointerdown', onOutside, true)
	window.removeEventListener('blur', close)
	window.removeEventListener('resize', close)
})

/** The window lost focus or changed size */
function close() {
	emit('close')
}
</script>

<template>
	<BottomSheet v-if="sheet" :label="head?.name ?? title ?? ''" @close="emit('close')">
		<div
			v-if="head"
			class="deliver-menu-sheet__head"
			:class="{ 'deliver-menu-sheet__head--editing': editing }"
			@click.capture="tapInSheet">
			<div class="deliver-menu-sheet__still">
				<NcIconSvgWrapper :svg="head.icon" :size="40" />
				<MediaStill
					v-if="head.fileId"
					:fileId="head.fileId"
					:scrubUrl="head.scrubUrl"
					:posterUrl="head.posterUrl"
					fit="contain" />
				<span v-if="head.comments" class="deliver-menu-sheet__badge deliver-menu-sheet__badge--start">
					<NcIconSvgWrapper :svg="commentIcon" :size="14" inline />
					{{ head.comments }}
				</span>
				<span v-if="head.runtime" class="deliver-menu-sheet__badge deliver-menu-sheet__badge--end">{{ head.runtime }}</span>
				<button
					v-if="head.rename && !editing"
					ref="pencil"
					type="button"
					class="deliver-menu-sheet__tool deliver-menu-sheet__pencil"
					:aria-label="t('deliver', 'Rename')"
					:title="t('deliver', 'Rename')"
					@click="startRename">
					<NcIconSvgWrapper :svg="renameIcon" :size="20" />
				</button>
			</div>
			<form v-if="editing" class="deliver-menu-sheet__rename" @submit.prevent="saveName(false)">
				<div class="deliver-menu-sheet__pick">
					<input
						ref="field"
						v-model="newName"
						class="deliver-menu-sheet__field"
						:aria-label="t('deliver', 'Name')"
						:aria-invalid="!keepsExtension || undefined"
						:readonly="saving"
						enterkeyhint="done"
						@keydown.esc.stop.prevent="cancelRename"
						@blur="leaveField">
					<button
						type="submit"
						class="deliver-menu-sheet__tool"
						:aria-label="t('deliver', 'Rename')"
						:title="t('deliver', 'Rename')"
						:disabled="saving">
						<NcIconSvgWrapper :svg="checkIcon" :size="20" />
					</button>
				</div>
				<p v-if="!keepsExtension" class="deliver-menu-sheet__fault">
					{{ t('deliver', 'Keep the extension {extension}.', { extension }) }}
				</p>
				<p class="deliver-menu-sheet__hint">
					{{ t('deliver', 'Don\'t rename files that are actively being worked on outside of Deliver.') }}
				</p>
			</form>
			<!-- Two lines at most, cut shortly before the extension as on the cards; the field shows it whole -->
			<div v-else class="deliver-menu-sheet__name">
				<NameText :name="shownName" :lines="2" />
			</div>
			<div v-if="head.line || head.timestamp || head.due" class="deliver-menu-sheet__line">
				<span>{{ head.line }}<template v-if="head.line && head.timestamp">
					·
				</template><NcDateTime v-if="head.timestamp" :timestamp="head.timestamp * 1000" /></span>
				<!-- The Due Date where one is set, a calendar alone where none is; either opens the date field -->
				<button
					v-if="head.due"
					ref="calendar"
					type="button"
					class="deliver-menu-sheet__when"
					:aria-label="head.due.value ? undefined : t('deliver', 'Set a Due Date')"
					:title="head.due.value ? t('deliver', 'Change the Due Date') : t('deliver', 'Set a Due Date')"
					:aria-expanded="picking ? 'true' : 'false'"
					@click="picking = !picking">
					<DueDate v-if="head.due.value" :modelValue="head.due.value" />
					<NcIconSvgWrapper v-else :svg="calendarIcon" :size="20" />
				</button>
			</div>
			<!-- A visible date field: Safari opens no picker for a hidden one; picking a day saves it -->
			<div v-if="picking" class="deliver-menu-sheet__picker">
				<div class="deliver-menu-sheet__pick">
					<input
						type="date"
						:value="head.due.value ?? ''"
						:aria-label="t('deliver', 'Due Date')"
						@change="pickDay($event.target.value)">
					<NcButton v-if="head.due.value" @click="setDue(null)">
						{{ t('deliver', 'Clear the Due Date') }}
					</NcButton>
				</div>
				<p class="deliver-menu-sheet__hint">
					{{ t('deliver', 'Members are reminded the day before and on the day.') }}
				</p>
			</div>
			<p v-if="fault" class="deliver-menu-sheet__fault" role="alert">
				{{ fault }}
			</p>
		</div>
		<div v-if="shownTitle" class="deliver-menu-sheet__title">
			{{ shownTitle }}
		</div>
		<!-- What an entry cannot hold, such as a field, in groups of its own above the entries -->
		<div v-if="$slots.default" class="deliver-sheet__groups deliver-menu-sheet__fields">
			<slot />
		</div>
		<div
			ref="menu"
			class="deliver-sheet__groups"
			role="menu"
			:aria-label="shownTitle ?? head?.name"
			@keydown="onKey">
			<template v-for="(group, index) in groups" :key="index">
				<h4 v-if="group[0].caption" class="deliver-menu-sheet__caption" aria-hidden="true">
					{{ group[0].caption }}
				</h4>
				<div
					role="group"
					class="deliver-sheet__group"
					:aria-label="group[0].caption">
					<a
						v-for="item in group"
						:key="item.key ?? item.label"
						:href="item.href ?? '#'"
						:download="item.download"
						:role="roleOf(item)"
						class="deliver-sheet__item"
						:class="{ 'deliver-sheet__item--danger': item.danger, 'deliver-sheet__item--disabled': item.disabled }"
						:aria-checked="item.checked === undefined ? undefined : String(item.checked)"
						:aria-disabled="item.disabled || undefined"
						:aria-haspopup="item.items ? 'menu' : undefined"
						:aria-describedby="item.description ? descriptionId(item) : undefined"
						@click="onEntry($event, item)">
						<PersonAvatar v-if="item.author" :author="item.author" :size="24" />
						<NcIconSvgWrapper v-else-if="item.icon" :svg="item.icon" :size="24" />
						<span class="deliver-sheet__label">
							{{ item.label }}
							<span
								v-if="item.description"
								:id="descriptionId(item)"
								class="deliver-menu-sheet__description"
								aria-hidden="true">{{ item.description }}</span>
						</span>
						<NcIconSvgWrapper v-if="item.checked" :svg="checkIcon" :size="24" />
						<NcIconSvgWrapper v-else-if="item.items" :svg="moreIcon" :size="24" />
					</a>
				</div>
			</template>
		</div>
	</BottomSheet>
	<Teleport v-else to="body">
		<ul
			ref="menu"
			class="deliver-context-menu"
			role="menu"
			:style="{ left: `${left}px`, top: `${top}px` }"
			:aria-label="shownTitle"
			@keydown="onKey"
			@contextmenu.prevent>
			<li v-if="shownTitle" role="presentation" class="deliver-context-menu__title">
				{{ shownTitle }}
			</li>
			<!-- The groups a phone's sheet shows, apart by a line -->
			<template v-for="(group, index) in groups" :key="index">
				<li v-if="index > 0" role="separator" class="deliver-context-menu__separator" />
				<li v-for="item in group" :key="keyOf(item)" role="none">
					<!-- Links for every entry: Nextcloud styles every button of its own, which shifts the icons -->
					<a
						:href="item.href ?? '#'"
						:download="item.download"
						:role="roleOf(item)"
						class="deliver-context-menu__item"
						:class="{ 'deliver-context-menu__item--danger': item.danger, 'deliver-context-menu__item--disabled': item.disabled }"
						:aria-checked="item.checked === undefined ? undefined : String(item.checked)"
						:aria-disabled="item.disabled || undefined"
						:aria-haspopup="item.items ? 'menu' : undefined"
						:aria-describedby="item.description ? descriptionId(item) : undefined"
						@click="item.href ? emit('close') : ($event.preventDefault(), item.disabled || choose(item))">
						<NcIconSvgWrapper :svg="item.checked ? checkIcon : item.icon" :size="20" />
						<span class="deliver-context-menu__label">
							{{ item.label }}
							<span
								v-if="item.description"
								:id="descriptionId(item)"
								class="deliver-context-menu__description"
								aria-hidden="true">{{ item.description }}</span>
						</span>
						<NcIconSvgWrapper v-if="item.items" :svg="moreIcon" :size="20" />
					</a>
				</li>
			</template>
		</ul>
	</Teleport>
</template>

<style scoped>
/* On a phone: what the entries act on, the still with its Comments and length, the whole name and a line below */
.deliver-menu-sheet__head {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: var(--default-grid-baseline);
	/* Clear of the body's scrollbar at either side */
	padding: 0 calc(2 * var(--default-grid-baseline)) calc(4 * var(--default-grid-baseline));
	text-align: center;
}

.deliver-menu-sheet__still {
	position: relative;
	display: flex;
	align-items: center;
	justify-content: center;
	width: 160px;
	aspect-ratio: 16 / 9;
	overflow: hidden;
	margin-bottom: calc(2 * var(--default-grid-baseline));
	border-radius: var(--border-radius-large);
	/* Dark behind a picture, as on the cards */
	background: #111;
	color: #bbb;
}

.deliver-menu-sheet__badge {
	position: absolute;
	bottom: 6px;
	display: flex;
	align-items: center;
	gap: 3px;
	padding: 1px 6px;
	border-radius: var(--border-radius);
	background: rgba(0, 0, 0, 0.7);
	color: #fff;
	font-size: 12px;
	font-weight: bold;
}

.deliver-menu-sheet__badge--start {
	inset-inline-start: 6px;
}

.deliver-menu-sheet__badge--end {
	inset-inline-end: 6px;
}

/* The whole name, on as many lines as it takes */
.deliver-menu-sheet__name {
	max-width: 100%;
	font-size: 18px;
	font-weight: bold;
	line-height: 1.3;
	overflow-wrap: anywhere;
}

/* While the name is a field, the head stays in sight above the entries, which scroll under it, and so above a keyboard (#342) */
.deliver-menu-sheet__head--editing {
	position: sticky;
	top: 0;
	z-index: 1;
	background: var(--color-main-background);
}

/* The pencil and the calendar: small round buttons; the resets keep Nextcloud's button style away */
.deliver-menu-sheet__head .deliver-menu-sheet__tool {
	display: flex;
	align-items: center;
	justify-content: center;
	width: var(--default-clickable-area);
	height: var(--default-clickable-area);
	min-height: 0;
	margin: 0;
	padding: 0;
	border: none;
	border-radius: 50%;
	background: var(--color-background-hover);
	color: var(--color-main-text);
	cursor: pointer;
}

/* The icon in the middle of its circle: as a block its glyph sat at the top */
.deliver-menu-sheet__tool :deep(.icon-vue) {
	display: flex;
	align-items: center;
	justify-content: center;
	opacity: 1;
}

.deliver-menu-sheet__head .deliver-menu-sheet__pencil {
	position: absolute;
	top: 6px;
	inset-inline-end: 6px;
	background: rgba(0, 0, 0, 0.7);
	color: #fff;
}

.deliver-menu-sheet__rename,
.deliver-menu-sheet__picker {
	display: flex;
	flex-direction: column;
	align-items: stretch;
	gap: var(--default-grid-baseline);
	width: 100%;
}

.deliver-menu-sheet__rename .deliver-menu-sheet__field {
	box-sizing: border-box;
	width: 100%;
	min-height: var(--default-clickable-area);
	margin: 0;
	font-size: 18px;
	font-weight: bold;
	text-align: center;
}

.deliver-menu-sheet__pick {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: calc(2 * var(--default-grid-baseline));
}

.deliver-menu-sheet__rename .deliver-menu-sheet__field {
	flex: 1;
	min-width: 0;
}

.deliver-menu-sheet__pick input[type=date] {
	-webkit-appearance: none;
	appearance: none;
	box-sizing: border-box;
	flex: 1;
	/* Safari on iOS gives a date field a native width of its own that overflows */
	min-width: 0;
	max-width: 220px;
	min-height: var(--default-clickable-area);
	margin: 0;
}

.deliver-menu-sheet__hint {
	color: var(--color-text-maxcontrast);
	font-size: 13px;
}

.deliver-menu-sheet__fault {
	color: var(--color-error-text);
	font-size: 13px;
}

.deliver-menu-sheet__line {
	color: var(--color-text-maxcontrast);
}

.deliver-menu-sheet__line {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: center;
	gap: var(--default-grid-baseline) calc(2 * var(--default-grid-baseline));
	font-size: var(--default-font-size, 15px);
}

/* A name cut before its end stays in the middle, as the whole one */
.deliver-menu-sheet__name :deep(.deliver-name__line) {
	justify-content: center;
}

/* The Due Date in the line, or a calendar alone; the resets keep Nextcloud's button style away */
.deliver-menu-sheet__line .deliver-menu-sheet__when {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-width: 32px;
	min-height: 32px;
	margin: 0;
	padding: 0;
	border: none;
	border-radius: var(--border-radius-pill);
	background: none;
	color: var(--color-main-text);
	font-weight: normal;
	cursor: pointer;
}

/* The icon's own box would take a button's height, its picture at the top of it: as high as the picture, it sits in the middle of the line */
.deliver-menu-sheet__when :deep(.icon-vue) {
	min-width: 0;
	min-height: 0;
	height: auto;
	opacity: 1;
}

.deliver-menu-sheet__description {
	display: block;
	color: var(--color-text-maxcontrast);
	font-size: var(--default-font-size);
}

.deliver-menu-sheet__fields {
	margin-bottom: calc(3 * var(--default-grid-baseline));
}

/* A group's heading, close over it */
.deliver-sheet__groups .deliver-menu-sheet__caption {
	margin-bottom: calc(-2 * var(--default-grid-baseline));
}

/* The sheet's name, as a dialog's sheet has it on top */
.deliver-menu-sheet__title {
	padding: 0 0 calc(3 * var(--default-grid-baseline));
	color: var(--color-main-text);
	font-weight: bold;
	text-align: center;
}

.deliver-context-menu {
	position: fixed;
	z-index: 10000;
	/* As wide as its entries wherever it opens: near the right edge it would shrink and be measured too narrow to move left of the point */
	width: max-content;
	min-width: 220px;
	max-width: calc(100vw - 16px);
	/* Taller than the window, as with many links in "Add to a Review Link…", it scrolls rather than leaving its last entries out of reach */
	max-height: calc(100vh - 16px);
	overflow-y: auto;
	box-sizing: border-box;
	padding: 4px;
	border-radius: var(--border-radius-large);
	background: var(--color-main-background);
	box-shadow: 0 1px 10px var(--color-box-shadow);
}

.deliver-context-menu__title {
	padding: 6px 12px 6px 8px;
	color: var(--color-text-maxcontrast);
	font-weight: bold;
}

.deliver-context-menu__item {
	box-sizing: border-box;
	display: flex;
	align-items: center;
	gap: 10px;
	width: 100%;
	min-height: var(--default-clickable-area);
	padding: 0 12px 0 8px;
	border-radius: var(--border-radius);
	color: var(--color-main-text);
	cursor: pointer;
}

/* Says why something cannot be done here, rather than leaving it out */
.deliver-context-menu__item--disabled {
	color: var(--color-text-maxcontrast);
	cursor: default;
}

.deliver-context-menu__item :deep(.icon-vue) {
	width: 20px;
	flex: none;
	min-width: 20px;
	height: 20px;
	opacity: 1;
}

.deliver-context-menu__item:hover,
.deliver-context-menu__item:focus-visible {
	background: var(--color-background-hover);
	outline: none;
}

.deliver-context-menu__item--danger {
	color: var(--color-error-text);
}

.deliver-context-menu__separator {
	margin: 4px 8px;
	border-top: 1px solid var(--color-border);
}

.deliver-context-menu__label {
	flex: 1;
	min-width: 0;
	padding: 4px 0;
}

/* A line under the label that says what the entry does, such as what becomes of the files (#310) */
.deliver-context-menu__description {
	display: block;
	max-width: 260px;
	color: var(--color-text-maxcontrast);
	font-size: var(--font-size-small, 13px);
	line-height: 1.3;
}

/* The danger entries say what they do in their own colour, their line under them in a quieter one */
.deliver-context-menu__item--danger .deliver-context-menu__description {
	color: var(--color-text-maxcontrast);
}
</style>
