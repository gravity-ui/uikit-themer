import chroma from 'chroma-js';
import {DEFAULT_THEME} from '../constants.js';
import {THEME_VARIANTS, type ThemeVariant} from '../types.js';
import {
    createPrivateColorCssVariable,
    createUtilityColorCssVariable,
    parseInternalPrivateColorReference,
    parseInternalUtilityColorReference,
} from '../utils.js';
import {THEME_PRIVATE_COLOR_VARIABLE_PREFIX} from '../variables.js';
import {generateJSON} from './generate.js';
import {
    getJsonThemeVariableKind,
    isJsonThemeColorReference,
    isJsonThemeFontFamilyReference,
} from './schema.js';
import type {JsonTheme, ValueWithReference} from './types.js';

export type JsonThemeValidationErrorCode =
    /** The theme itself is not an object */
    | 'invalid-theme'
    /** The theme format has no such variable */
    | 'unknown-variable'
    /** The entry of the variable has a wrong shape */
    | 'invalid-entry'
    /** The value of a color variable is not a color */
    | 'invalid-color'
    /** `ref` is not a variable that this kind of variable can refer to */
    | 'invalid-reference'
    /** `ref` points to a variable that exists neither in the theme nor in DEFAULT_THEME */
    | 'missing-reference'
    /** References between colors form a cycle */
    | 'circular-reference';

export type JsonThemeValidationError = {
    code: JsonThemeValidationErrorCode;
    /** CSS variable the error belongs to */
    variable?: string;
    /** Theme variant of a color variable the error belongs to */
    theme?: ThemeVariant;
    message: string;
};

export type JsonThemeValidationResult = {
    valid: boolean;
    errors: JsonThemeValidationError[];
};

const isThemeVariant = (key: string): key is ThemeVariant => {
    return (THEME_VARIANTS as readonly string[]).includes(key);
};

const isValidColorEntryMap = (entry: Record<string, unknown>) => {
    return (
        Object.keys(entry).every(isThemeVariant) &&
        THEME_VARIANTS.every((theme) =>
            theme === 'light' || theme === 'dark'
                ? isValueEntry(entry[theme], true)
                : entry[theme] === undefined || isValueEntry(entry[theme], true),
        )
    );
};

const hasOwn = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key);

const isRecord = (value: unknown): value is Record<string, unknown> => {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
};

/**
 * Checks the shape of a `{value, ref?}` entry. A `ref` set to undefined is treated as omitted:
 * `generateJSON` returns such entries before the theme is serialized.
 */
const isValueEntry = (entry: unknown, withReference: boolean): entry is ValueWithReference => {
    if (!isRecord(entry) || typeof entry.value !== 'string') {
        return false;
    }

    return Object.entries(entry).every(([key, value]) => {
        if (key === 'value') {
            return true;
        }

        return key === 'ref' && withReference && (value === undefined || typeof value === 'string');
    });
};

/**
 * Returns the variable an internal reference points to: `private.brand.550-solid` or
 * `utility.base-brand`. `parseJSON` resolves such a reference in `value` of a utility or
 * illustration color, so themes exported before `generateJSON` started to resolve them stay valid.
 */
const getInternalReferenceVariable = (value: string) => {
    const privateColor = parseInternalPrivateColorReference(value);

    if (privateColor) {
        return createPrivateColorCssVariable(
            privateColor.mainColorToken,
            privateColor.privateColorCode,
        );
    }

    const utilityColor = parseInternalUtilityColorReference(value);

    return utilityColor ? createUtilityColorCssVariable(utilityColor) : undefined;
};

let defaultJsonTheme: JsonTheme | undefined;

/** Variables that `parseJSON` takes from DEFAULT_THEME when the theme omits them. */
const getDefaultJsonTheme = () => {
    if (!defaultJsonTheme) {
        defaultJsonTheme = generateJSON({theme: DEFAULT_THEME, libraries: ['illustrations']});
    }

    return defaultJsonTheme;
};

/**
 * Validates a theme in the JSON format: the input of `parseJSON` and the output of `generateJSON`.
 *
 * Checks that the theme has only known variables, that every entry has the shape of its variable
 * (the same rules as in the JSON Schema from `createJsonThemeSchema`), that color values are colors
 * and that references point to existing variables and do not form cycles.
 *
 * A utility or illustration color may keep an internal reference (`private.brand.550-solid`,
 * `utility.base-brand`) in `value`: `parseJSON` resolves it, so it is checked as a reference.
 *
 * A compact theme made with `ignoreDefaultValues` is valid: omitted variables and reference
 * targets are taken from DEFAULT_THEME, as `parseJSON` does.
 *
 * @example
 * const {valid, errors} = validateJSON(JSON.parse(text));
 * if (valid) {
 *     const theme = parseJSON(JSON.parse(text));
 * }
 *
 * @param input - The JSON theme to validate
 * @returns Validation result with the list of errors
 */
export function validateJSON(input: unknown): JsonThemeValidationResult {
    if (!isRecord(input)) {
        return {
            valid: false,
            errors: [{code: 'invalid-theme', message: 'Theme must be an object'}],
        };
    }

    const errors: JsonThemeValidationError[] = [];
    /** References of well-formed color entries: variable -> theme -> target. */
    const colorReferences = new Map<string, Partial<Record<ThemeVariant, string>>>();
    const defaults = getDefaultJsonTheme();
    const hasVariable = (variable: string) => {
        return hasOwn(input, variable) || hasOwn(defaults, variable);
    };

    for (const [variable, entry] of Object.entries(input)) {
        const kind = getJsonThemeVariableKind(variable);

        if (!kind) {
            errors.push({
                code: 'unknown-variable',
                variable,
                message: `Unknown variable ${variable}`,
            });
            continue;
        }

        if (kind === 'color') {
            if (!isRecord(entry) || !isValidColorEntryMap(entry)) {
                errors.push({
                    code: 'invalid-entry',
                    variable,
                    message: `${variable} must be {light: {value, ref?}, dark: {value, ref?}, light-hc?: {value, ref?}, dark-hc?: {value, ref?}}`,
                });
                continue;
            }

            const references: Partial<Record<ThemeVariant, string>> = {};

            for (const theme of THEME_VARIANTS) {
                const valueEntry = entry[theme] as ValueWithReference | undefined;

                if (!valueEntry) {
                    continue;
                }

                const {value, ref: explicitReference} = valueEntry;
                // parseJSON does not resolve internal references in private colors
                const internalReference = variable.startsWith(THEME_PRIVATE_COLOR_VARIABLE_PREFIX)
                    ? undefined
                    : getInternalReferenceVariable(value);
                // As in parseJSON, an internal reference in `value` wins over `ref`
                const ref = internalReference ?? explicitReference;

                // generateJSON exports a private color that exists in one theme only with an empty value in the other
                if (!internalReference && value !== '' && !chroma.valid(value)) {
                    errors.push({
                        code: 'invalid-color',
                        variable,
                        theme,
                        message: `${theme} value of ${variable} is not a color: ${value}`,
                    });
                }

                if (ref === undefined) {
                    continue;
                }

                if (!isJsonThemeColorReference(ref)) {
                    errors.push({
                        code: 'invalid-reference',
                        variable,
                        theme,
                        message: `${theme} value of ${variable} can refer only to a utility or private color, got ${ref}`,
                    });
                } else if (hasVariable(ref)) {
                    references[theme] = ref;
                } else {
                    errors.push({
                        code: 'missing-reference',
                        variable,
                        theme,
                        message: `${theme} value of ${variable} refers to ${ref}, which is neither in the theme nor in the default theme`,
                    });
                }
            }

            colorReferences.set(variable, references);
            continue;
        }

        if (!isValueEntry(entry, kind === 'text-font-family')) {
            errors.push({
                code: 'invalid-entry',
                variable,
                message:
                    kind === 'text-font-family'
                        ? `${variable} must be {value, ref?}`
                        : `${variable} must be {value}`,
            });
            continue;
        }

        if (entry.ref === undefined) {
            continue;
        }

        if (!isJsonThemeFontFamilyReference(entry.ref)) {
            errors.push({
                code: 'invalid-reference',
                variable,
                message: `${variable} can refer only to a font family variable, got ${entry.ref}`,
            });
        } else if (!hasVariable(entry.ref)) {
            errors.push({
                code: 'missing-reference',
                variable,
                message: `${variable} refers to ${entry.ref}, which is neither in the theme nor in the default theme`,
            });
        }
    }

    const getReference = (variable: string, theme: ThemeVariant) => {
        const references = colorReferences.get(variable);

        if (references) {
            return references[theme];
        }

        // An invalid entry of the theme is already reported and does not fall back to the default one
        if (hasOwn(input, variable)) {
            return undefined;
        }

        const entry = defaults[variable];

        return entry && 'light' in entry ? entry[theme]?.ref : undefined;
    };

    for (const variable of colorReferences.keys()) {
        for (const theme of THEME_VARIANTS) {
            const visited = new Set([variable]);
            let current = getReference(variable, theme);

            while (current !== undefined && !visited.has(current)) {
                visited.add(current);
                current = getReference(current, theme);
            }

            // A variable that only leads into a cycle is not reported, the members of the cycle are
            if (current === variable) {
                errors.push({
                    code: 'circular-reference',
                    variable,
                    theme,
                    message: `${theme} value of ${variable} refers to itself through ${Array.from(visited).slice(1).join(' -> ') || variable}`,
                });
            }
        }
    }

    return {valid: errors.length === 0, errors};
}
