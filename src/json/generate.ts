import {isEqual} from 'lodash-es';
import type {BorderSize} from '../borders/types.js';
import {DEFAULT_THEME} from '../constants.js';
import {createBorderRadiusCssVariable} from '../borders/utils.js';
import type {AnyPrivateColorToken} from '../private-colors/types.js';
import type {UtilityIllustrationColor} from '../libraries/illustrations/types.js';
import {
    THEME_VARIANTS,
    type ColorOptions,
    type GenerateOptions,
    type GravityTheme,
    type ThemizedColorOptions,
    type UtilityColor,
} from '../types.js';
import {
    TEXT_GROUP_PROPERTIES,
    TEXT_GROUPS,
    TEXT_VARIANT_PROPERTIES,
    type TextGroup,
    type TextVariant,
} from '../typography/types.js';
import {
    createFontCssVariable,
    createTextCssVariable,
    generateCssFontFamily,
} from '../typography/utils.js';
import {
    createIllustrationColorCssVariable,
    replaceReferencesInIllustrationColors,
} from '../libraries/illustrations/utils.js';
import {
    createPrivateColorCssVariable,
    createUtilityColorCssVariable,
    isInternalPrivateColorReference,
    isInternalUtilityColorReference,
    parseInternalPrivateColorReference,
    parseInternalUtilityColorReference,
    replaceReferencesInUtilityColors,
} from '../utils.js';
import {isValueWithReference, type JsonTheme, type ThemizedValueWithReference} from './types.js';

const normalizeColorOptionsForExport = (options: ColorOptions): ColorOptions => {
    let ref = options.ref ? options.ref : undefined;

    if (ref) {
        if (isInternalPrivateColorReference(ref)) {
            const parseResult = parseInternalPrivateColorReference(ref);
            if (parseResult) {
                const {mainColorToken, privateColorCode} = parseResult;
                ref = createPrivateColorCssVariable(mainColorToken, privateColorCode);
            }
        } else if (isInternalUtilityColorReference(ref)) {
            const utilityColor = parseInternalUtilityColorReference(ref);
            if (utilityColor) {
                ref = createUtilityColorCssVariable(utilityColor);
            }
        } else {
            ref = undefined;
        }
    }

    return {
        value: options.value,
        ref,
    };
};

const buildThemizedColorExport = (color: ThemizedColorOptions): ThemizedValueWithReference => {
    const entry: ThemizedValueWithReference = {
        light: normalizeColorOptionsForExport(color.light),
        dark: normalizeColorOptionsForExport(color.dark),
    };

    for (const themeVariant of ['light-hc', 'dark-hc'] as const) {
        const variantValue = color[themeVariant];
        if (variantValue) {
            entry[themeVariant] = normalizeColorOptionsForExport(variantValue);
        }
    }

    return entry;
};

const generateFullJSON = (
    theme: GravityTheme,
    libraries: GenerateOptions['libraries'],
): JsonTheme => {
    const result: JsonTheme = {};

    for (const [key, value] of Object.entries(theme.typography.fontFamilies)) {
        const cssVariable = createFontCssVariable(key);
        if (value) {
            result[cssVariable] = {value: generateCssFontFamily(value)};
        }
    }

    for (const [group, value] of Object.entries(theme.typography.groups)) {
        for (const property of TEXT_GROUP_PROPERTIES) {
            const cssVariable = createTextCssVariable({
                group: group as TextGroup,
                property,
            });
            if (property === 'font-family') {
                const val = value[property];
                const refCssVariable = createFontCssVariable(val);
                const clearValue = result[refCssVariable];

                result[cssVariable] = {
                    value: isValueWithReference(clearValue) ? clearValue.value : val,
                    ref: refCssVariable,
                };
            } else {
                result[cssVariable] = {value: value[property].toString()};
            }
        }
    }

    for (const group of TEXT_GROUPS) {
        for (const [variant, value] of Object.entries(theme.typography.variants)) {
            for (const property of TEXT_VARIANT_PROPERTIES) {
                const cssVariable = createTextCssVariable({
                    group: group as TextGroup,
                    property,
                    variant: variant as TextVariant,
                });
                result[cssVariable] = {value: value[property]};
            }
        }
    }

    for (const [colorToken, themizedPrivateColors] of Object.entries(theme.privateColors)) {
        for (const themeVariant of THEME_VARIANTS) {
            const palette = themizedPrivateColors[themeVariant];
            if (!palette) {
                continue;
            }

            for (const [privateColorToken, value] of Object.entries(palette)) {
                const cssVariable = createPrivateColorCssVariable(
                    colorToken,
                    privateColorToken as AnyPrivateColorToken,
                );

                if (!result[cssVariable]) {
                    result[cssVariable] = {
                        light: {value: ''},
                        dark: {value: ''},
                    };
                }

                (result[cssVariable] as ThemizedValueWithReference)[themeVariant] = value;
            }
        }
    }

    // A theme can keep an internal reference in `value` (`private.brand.550-solid`) without `ref`.
    // The JSON format has only colors in `value`, so such references are resolved, as the parsers do.
    const utilityColors = replaceReferencesInUtilityColors(
        theme.utilityColors,
        theme.privateColors,
    );

    for (const [colorToken, value] of Object.entries(utilityColors)) {
        const cssVariable = createUtilityColorCssVariable(colorToken as UtilityColor);

        result[cssVariable] = buildThemizedColorExport(value);
    }

    if (theme.libraries?.illustrations && libraries?.includes('illustrations')) {
        const illustrationColors = replaceReferencesInIllustrationColors(
            theme.libraries.illustrations,
            theme.privateColors,
            utilityColors,
        );

        for (const [colorToken, value] of Object.entries(illustrationColors)) {
            const cssVariable = createIllustrationColorCssVariable(
                colorToken as UtilityIllustrationColor,
            );

            result[cssVariable] = buildThemizedColorExport(value);
        }
    }

    for (const [size, value] of Object.entries(theme.borders)) {
        const cssVariable = createBorderRadiusCssVariable(size as BorderSize);
        result[cssVariable] = {
            value,
        };
    }

    return result;
};

/**
 * Generates a JSON theme from a GravityTheme object.
 *
 * With `ignoreDefaultValues` the result contains only the variables that differ from
 * DEFAULT_THEME. A themized variable is exported as a whole (both `light` and `dark`)
 * when at least one of its variants differs, so the result is still a valid input for
 * `parseJSON`, which fills the omitted variables from DEFAULT_THEME.
 * @param options - The options for generating JSON
 * @returns JSON theme representation
 */
export function generateJSON({theme, libraries, ignoreDefaultValues}: GenerateOptions): JsonTheme {
    const result = generateFullJSON(theme, libraries);

    if (!ignoreDefaultValues) {
        return result;
    }

    const defaultResult = generateFullJSON(DEFAULT_THEME, libraries);

    return Object.fromEntries(
        Object.entries(result).filter(([cssVariable, value]) => {
            return !isEqual(value, defaultResult[cssVariable]);
        }),
    );
}
