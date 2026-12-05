import { academicYear } from '#lib/data/academicYear.ts';
import { DemoFolders } from '#lib/demo/persona.ts';
import { entryId, userFolderId, type UserFolder, type ViewSettings } from './model.ts';

/*
 * The demo student's folders: one a classmate shared (lessons only) and one of another programme
 * with its exam dates, as Android's demo has them. The store writes them once per demo account.
 */
export function demoFolders(
	now: number,
	newId: () => string = () => crypto.randomUUID()
): { folders: UserFolder[]; views: ViewSettings[] } {
	const stamp = new Date(now).toISOString();
	const year = academicYear(new Date(now));
	const folders = DemoFolders.map((folder, index): UserFolder => ({
		...folder.definition(year),
		id: newId(),
		kind: folder.kind,
		programName: folder.programName,
		sortOrder: index,
		createdAt: stamp,
		updatedAt: stamp,
		deletedAt: null
	}));
	const views = folders.map((folder, index): ViewSettings => ({
		id: entryId(userFolderId(folder.id), 'lesson'),
		colorKey: DemoFolders[index].colorKey,
		updatedAt: stamp
	}));
	return { folders, views };
}
