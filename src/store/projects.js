import { defineStore } from 'pinia'
import { archiveProject, createNamedProject, createProject, getProject, listProjects, muteProject, removeProject, removeProjectLogo, unarchiveProject, updateProject, uploadProjectLogo } from '../api.js'
import { t } from '../lib/l10n.js'
import { tellKept } from '../projectFiles.js'

/**
 * @param {object} project - a Project as the server sends it
 * @return {object} the same, with No Project named in the reader's language
 */
const named = (project) => project.none ? { ...project, name: t('deliver', 'No Project') } : project

export const useProjectsStore = defineStore('projects', {
	state: () => ({
		projects: [],
		/** The Archived Projects, listed on their own (ADR 0024) */
		archived: [],
		/** Project id → Project with its Asset tree */
		details: {},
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
		 * @param {number} id - the Project that went into the archive or came out, which changes what may be done in it
		 */
		async readAgain(id) {
			await Promise.all([this.fetchAll(), this.details[id] && this.fetch(id)])
		},
	},
})
