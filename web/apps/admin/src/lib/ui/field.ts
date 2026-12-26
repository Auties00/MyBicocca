export interface FieldSpec {
	label: string;
	type: 'text' | 'long' | 'number' | 'choice' | 'check' | 'list';
	required?: boolean;
	/** Decimals shown for a number. */
	digits?: number;
	unit?: string;
	/** For a choice: values and their names. */
	options?: readonly (readonly [string, string])[];
	suggestions?: readonly string[];
}
