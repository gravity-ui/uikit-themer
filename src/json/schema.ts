import {BORDER_SIZES} from '../borders/types.js';
import {createBorderRadiusCssVariable} from '../borders/utils.js';
import {UTILITY_ILLUSTRATIONS_COLORS} from '../libraries/illustrations/types.js';
import {createIllustrationColorCssVariable} from '../libraries/illustrations/utils.js';
import {ALL_PRIVATE_VARIABLES} from '../private-colors/constants.js';
import {UTILITY_COLORS} from '../types.js';
import {
    TEXT_GROUP_PROPERTIES,
    TEXT_GROUPS,
    TEXT_VARIANT_PROPERTIES,
    TEXT_VARIANTS,
} from '../typography/types.js';
import {createTextCssVariable} from '../typography/utils.js';
import {createUtilityColorCssVariable} from '../utils.js';
import {THEME_FONT_VARIABLE_PREFIX, THEME_PRIVATE_COLOR_VARIABLE_PREFIX} from '../variables.js';

/**
 * Kind of a JSON theme variable. It defines the shape of the variable entry:
 * - `color` - `{light, dark, 'light-hc'?, 'dark-hc'?}` of `{value, ref?}`, `ref` points to another color variable
 * - `font-family` - `{value}` with a CSS font-family
 * - `text-font-family` - `{value, ref?}`, `ref` points to a `--g-font-family-*` variable
 * - `value` - plain `{value}`
 */
export type JsonThemeVariableKind = 'color' | 'font-family' | 'text-font-family' | 'value';

const NAME_PART = '[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*';

/** Pattern of private color variables, for example `--g-color-private-brand-550-solid`. */
export const PRIVATE_COLOR_VARIABLE_PATTERN = `^${THEME_PRIVATE_COLOR_VARIABLE_PREFIX}-${NAME_PART}-(?:${ALL_PRIVATE_VARIABLES.join('|')})$`;

/** Pattern of font family variables, for example `--g-font-family-sans`. */
export const FONT_FAMILY_VARIABLE_PATTERN = `^${THEME_FONT_VARIABLE_PREFIX}-${NAME_PART}$`;

const PRIVATE_COLOR_VARIABLE_RE = new RegExp(PRIVATE_COLOR_VARIABLE_PATTERN);
const FONT_FAMILY_VARIABLE_RE = new RegExp(FONT_FAMILY_VARIABLE_PATTERN);

const createKnownVariables = () => {
    const variables = new Map<string, JsonThemeVariableKind>();

    for (const color of UTILITY_COLORS) {
        variables.set(createUtilityColorCssVariable(color), 'color');
    }

    for (const color of UTILITY_ILLUSTRATIONS_COLORS) {
        variables.set(createIllustrationColorCssVariable(color), 'color');
    }

    for (const group of TEXT_GROUPS) {
        for (const property of TEXT_GROUP_PROPERTIES) {
            variables.set(
                createTextCssVariable({group, property}),
                property === 'font-family' ? 'text-font-family' : 'value',
            );
        }

        for (const variant of TEXT_VARIANTS[group]) {
            for (const property of TEXT_VARIANT_PROPERTIES) {
                variables.set(createTextCssVariable({group, variant, property}), 'value');
            }
        }
    }

    for (const size of BORDER_SIZES) {
        variables.set(createBorderRadiusCssVariable(size), 'value');
    }

    return variables;
};

/** Variables with a fixed name. Private colors and font families are matched by pattern. */
const KNOWN_VARIABLES = createKnownVariables();

/**
 * Returns the kind of a JSON theme variable or undefined if the theme has no such variable.
 *
 * @example
 * getJsonThemeVariableKind('--g-color-base-brand') === 'color'
 * getJsonThemeVariableKind('--g-color-private-brand-550-solid') === 'color'
 * getJsonThemeVariableKind('--g-text-body-font-family') === 'text-font-family'
 * getJsonThemeVariableKind('--g-color-text-primry') === undefined
 *
 * @param variable - CSS variable name
 * @returns Kind of the variable or undefined
 */
export function getJsonThemeVariableKind(variable: string): JsonThemeVariableKind | undefined {
    const kind = KNOWN_VARIABLES.get(variable);

    if (kind) {
        return kind;
    }

    if (PRIVATE_COLOR_VARIABLE_RE.test(variable)) {
        return 'color';
    }

    if (FONT_FAMILY_VARIABLE_RE.test(variable)) {
        return 'font-family';
    }

    return undefined;
}

/**
 * Checks if a CSS variable can be referenced by a color variable:
 * only utility and private colors can.
 * @param variable - CSS variable name
 * @returns True if the variable is a valid target of a color reference
 */
export function isJsonThemeColorReference(variable: string) {
    return UTILITY_COLOR_VARIABLES.has(variable) || PRIVATE_COLOR_VARIABLE_RE.test(variable);
}

/**
 * Checks if a CSS variable can be referenced by a text group font-family variable.
 * @param variable - CSS variable name
 * @returns True if the variable is a font family variable
 */
export function isJsonThemeFontFamilyReference(variable: string) {
    return FONT_FAMILY_VARIABLE_RE.test(variable);
}

const UTILITY_COLOR_VARIABLES = new Set<string>(UTILITY_COLORS.map(createUtilityColorCssVariable));

const DEFINITIONS: Record<JsonThemeVariableKind, string> = {
    color: '#/definitions/color',
    'font-family': '#/definitions/value',
    'text-font-family': '#/definitions/textFontFamily',
    value: '#/definitions/value',
};

/**
 * Creates a JSON Schema (draft-07) of the JSON theme format.
 *
 * The schema is built from the same constants as `generateJSON`, so it always lists
 * the variables of the current package version. It describes the structure only:
 * known variable names and the shape of their entries. Use `validateJSON` to also check
 * color values and references between variables.
 * @returns JSON Schema object
 */
export function createJsonThemeSchema() {
    const properties: Record<string, {$ref: string}> = {};

    for (const [variable, kind] of KNOWN_VARIABLES) {
        properties[variable] = {$ref: DEFINITIONS[kind]};
    }

    return {
        $schema: 'http://json-schema.org/draft-07/schema#',
        title: 'Gravity UI theme',
        description:
            'Theme in the JSON format of @gravity-ui/uikit-themer. A variable omitted from the theme keeps its default value.',
        type: 'object',
        properties,
        patternProperties: {
            [PRIVATE_COLOR_VARIABLE_PATTERN]: {$ref: DEFINITIONS.color},
            [FONT_FAMILY_VARIABLE_PATTERN]: {$ref: DEFINITIONS['font-family']},
        },
        additionalProperties: false,
        definitions: {
            value: {
                type: 'object',
                properties: {
                    value: {type: 'string'},
                },
                required: ['value'],
                additionalProperties: false,
            },
            textFontFamily: {
                type: 'object',
                properties: {
                    value: {type: 'string'},
                    ref: {
                        description: 'Font family variable the text group uses',
                        type: 'string',
                        pattern: FONT_FAMILY_VARIABLE_PATTERN,
                    },
                },
                required: ['value'],
                additionalProperties: false,
            },
            colorReference: {
                description: 'Utility or private color variable the color refers to',
                anyOf: [
                    {enum: Array.from(UTILITY_COLOR_VARIABLES)},
                    {type: 'string', pattern: PRIVATE_COLOR_VARIABLE_PATTERN},
                ],
            },
            colorValue: {
                type: 'object',
                properties: {
                    value: {type: 'string'},
                    ref: {$ref: '#/definitions/colorReference'},
                },
                required: ['value'],
                additionalProperties: false,
            },
            color: {
                type: 'object',
                properties: {
                    light: {$ref: '#/definitions/colorValue'},
                    dark: {$ref: '#/definitions/colorValue'},
                    'light-hc': {$ref: '#/definitions/colorValue'},
                    'dark-hc': {$ref: '#/definitions/colorValue'},
                },
                required: ['light', 'dark'],
                additionalProperties: false,
            },
        },
    };
}
