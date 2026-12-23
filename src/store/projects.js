import { defineStore } from 'pinia'
import { archiveProject, createNamedProject, createProject, getProject, listProjects, listReviewLinks, muteProject, removeProject, removeProjectLogo, unarchiveProject, updateProject, uploadProjectLogo } from '../api.js'
import { t } from '../lib/l10n.js'
import { linkTitle } from '../lib/linkTitle.js'
import { tellKept } from '../projectFiles.js'

/**
 * @param {object} project - a Project as the server sends it
 * @return {object} the same, with No Project named in the reader's language
 */
const named = (project) => project.none ? { ...project, name: t('deliver', 'No Project') } : project

/** Project id → the reading of its Review Links that is newest, so an older answer arriving later is dropped */
const linkReads = new Map()

export const useProjectsStore = defineStore('projects', {
	state: () => ({
		projects: [],
		/** The Archived Projects, listed on their own (ADR 0024) */
		archived: [],
		/** Project id → Project with its Asset tree */
		details: {},
		/** Project id → its Review Links (with their titles), its Reviewers and whether mail goes out, for its navigation and its Assets' menus (#310) */
		links: {},
		loaded: false,
	}),
	actions: {
		async fetchAll() {
			const all = (await listProjects()).map(named)
			this.projects = all.filter((each) => each.archivedAt === null)
			this.archived = all.filter((each) => each.archivedAt !== null)
			this.loaded = true
		},
		async fetch(id) {
			this.details[id] = named(await getProject(id))
		},
		/**
		 * Reads a Project's Review Links again, once the Project is read and only
		 * with Share there (ADR 0016): without, as in an Archived Project, there
		 * are none to read and the server would refuse
		 *
		 * @param {number} id - the Project, 0 for No Project
		 */
		async fetchLinks(id) {
			const read = (linkReads.get(id) ?? 0) + 1
			linkReads.set(id, read)
			if (!this.details[id]?.access?.share) {
				delete this.links[id]
				return
			}
			const found = await listReviewLinks(id).catch(() => ({ links: [], reviewers: [], canMail: false }))
			if (linkReads.get(id) === read) {
				this.links[id] = { links: found.links.map((link) => ({ ...link, title: linkTitle(link) })), reviewers: found.reviewers, canMail: found.canMail }
			}
		},
		/**
		 * @param {number} folderId - the folder to turn into a Project
		 * @return {Promise<object>} the new Project
		 */
		async create(folderId) {
			const project = await createProject(folderId, true)
			await this.fetchAll()
			return project
		},
		/**
		 * @param {string} name - what to call it
		 * @return {Promise<object>} the new Project, which collects files from anywhere
		 */
		async createNamed(name) {
			const project = await createNamedProject(name)
			await this.fetchAll()
			return project
		},
		/**
		 * @param {number} id - the Project
		 * @param {object} fields - settings to change
		 * @param {boolean} [fields.muted] - my notifications from this Project, instead of a setting
		 */
		async save(id, { muted, ...settings }) {
			this.changed(id, muted === undefined ? await updateProject(id, settings) : await muteProject(id, muted))
		},
		/**
		 * @param {number} id - the Project
		 * @param {?File} file - the logo of its Review Links, or null to remove it (story 199)
		 */
		async setLogo(id, file) {
			this.changed(id, file === null ? await removeProjectLogo(id) : await uploadProjectLogo(id, file))
		},
		/**
		 * @param {number} id - the Project
		 * @param {object} changed - what the server answered of it
		 */
		changed(id, changed) {
			for (const project of [this.projects.find((each) => each.id === id), this.details[id]]) {
				if (project) {
					Object.assign(project, changed)
				}
			}
		},
		/**
		 * @param {number} id - the Project to delete
		 * @param {{trashFiles: boolean}} options - whether its files go to the trash of Files too
		 */
		async remove(id, options) {
			tellKept(await removeProject(id, options))
			this.projects = this.projects.filter((each) => each.id !== id)
			this.archived = this.archived.filter((each) => each.id !== id)
			delete this.details[id]
		},
		/**
		 * @param {number} id - the Project to archive
		 * @param {{trashFiles: boolean}} options - whether its files go to the trash of Files too
		 */
		async archive(id, options) {
			tellKept(await archiveProject(id, options))
			await this.readAgain(id)
		},
		/**
		 * @param {number} id - the Project to take out of the archive
		 */
		async unarchive(id) {
			await unarchiveProject(id)
			await this.readAgain(id)
		},
		/**
		 * @param {number} id - the Project where what I may do changed, and with Share whether its Review Links are mine to manage
		 */
		async fetchAccess(id) {
			const { access, manages } = await getProject(id)
			this.changed(id, { access, manages })
			await this.fetchLinks(id)
		},
		/**
		 * @param {number} id - the Project that went into the archive or came out, which changes what may be done in it
		 */
		async readAgain(id) {
			await Promise.all([this.fetchAll(), this.details[id] && this.fetch(id)])
			// Out of the archive its links are there to manage again, in again they are not
			if (this.details[id]) {
				await this.fetchLinks(id)
			}
		},
	},
})
