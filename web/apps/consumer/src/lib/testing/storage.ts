/** Web Storage in memory, as a tab has it, for tests. */
export function memoryStorage(): Storage & { readonly size: number } {
	const items = new Map<string, string>();
	return {
		get length() {
			return items.size;
		},
		get size() {
			return items.size;
		},
		key: (index: number) => [...items.keys()][index] ?? null,
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => void items.set(key, String(value)),
		removeItem: (key: string) => void items.delete(key),
		clear: () => items.clear()
	};
}
