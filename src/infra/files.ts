import { readdir } from 'node:fs/promises'
import type { Folder } from '../domain/files'
import { workbooks } from '../domain/files'

/** Книги Excel в папке. Какой файл чей, решает domain (matchFile). */
export async function readFolder(dir: string): Promise<Folder> {
  return { dir, names: workbooks(await readdir(dir)) }
}
