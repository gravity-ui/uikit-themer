import {cloneDeep} from 'lodash-es';
import {DEFAULT_THEME} from '../constants.js';
import {THEME_VARIANTS, type GravityTheme, type ThemizedColorOptions} from '../types.js';
import {
    isIllustrationColorCssVariable,
    getIllustrationColorTypeFromCssVariable,
    replaceReferencesInIllustrationColors,
} from '../libraries/illustrations/utils.js';
import {
    createInternalColorReference,
    getUtilityColorTypeFromCssVariable,
    isColorCssVariable,
    isPrivateColorCssVariable,
    isUtilityColorCssVariable,
    parsePrivateColorCssVariable,
    restoreBaseColorsFromPrivateColors,
    replaceReferencesInUtilityColors,
} from '../utils.js';
import {
    getKeyFromCssFontVariable,
    isFontCssVariable,
    isTextCssVariable,
    parseCssFontFamily,
    parseTextCssVariable,
} from '../typography/utils.js';
import {
    type JsonTheme,
    isThemizedValueWithReference,
    isValueWithReference,
    type ThemizedValueWithReference,
    type ValueWithReference,
} from './types.js';
import {getSizeFromCssBorderSizeVariable, isBorderRadiusCssVariable} from '../borders/utils.js';

const applyPrivateColorVariable = (
    theme: GravityTheme,
    cssVariable: string,
    parameters: ThemizedValueWithReference,
) => {
    try {
        const {mainColorToken, privateColorToken} = parsePrivateColorCssVariable(cssVariable);

        if (!theme.baseColors[mainColorToken]) {
            theme.baseColors[mainColorToken] = {
                light: {
                    value: '',
                },
                dark: {
                    value: '',
                },
            };
        }

        if (!theme.privateColors[mainColorToken]) {
            theme.privateColors[mainColorToken] = {
                light: {},
                dark: {},
            };
        }

        for (const themeType of THEME_VARIANTS) {
            const themeParameter = parameters[themeType];
            if (!themeParameter) {
                continue;
            }

            theme.privateColors[mainColorToken][themeType] ??= {};
            theme.privateColors[mainColorToken][themeType]![privateColorToken] = themeParameter;
        }
    } catch (error) {
        console.error(error);
        return;
    }
};

const resolveJsonColorOption = ({value, ref}: ValueWithReference) => {
    let resolvedRef = ref;

    if (resolvedRef) {
        const internalColorReference = createInternalColorReference(resolvedRef);
        if (internalColorReference) {
            resolvedRef = internalColorReference;
        }
    }

    return {value, ref: resolvedRef};
};

const applyThemizedJsonColor = (
    target: ThemizedColorOptions,
    parameters: ThemizedValueWithReference,
) => {
    for (const themeType of THEME_VARIANTS) {
        const themeParameter = parameters[themeType];
        if (!themeParameter) {
            continue;
        }

        target[themeType] = resolveJsonColorOption(themeParameter);
    }
};

const applyUtilityColorVariable = (
    theme: GravityTheme,
    cssVariable: string,
    parameters: ThemizedValueWithReference,
) => {
    const utilityColorType = getUtilityColorTypeFromCssVariable(cssVariable);

    if (!utilityColorType) {
        console.error(`Error when parse utility variable ${cssVariable}`);
        return;
    }

    applyThemizedJsonColor(theme.utilityColors[utilityColorType], parameters);
};

const applyIllustrationColorVariable = (
    theme: GravityTheme,
    cssVariable: string,
    parameters: ThemizedValueWithReference,
) => {
    const illustrationColorType = getIllustrationColorTypeFromCssVariable(cssVariable);

    if (!illustrationColorType) {
        console.error(`Error when parse illustration variable ${cssVariable}`);
        return;
    }

    if (!theme.libraries?.illustrations) {
        return;
    }

    applyThemizedJsonColor(theme.libraries.illustrations[illustrationColorType], parameters);
};

const applyFontVariable = (
    theme: GravityTheme,
    cssVariable: string,
    parameters: ValueWithReference,
) => {
    const key = getKeyFromCssFontVariable(cssVariable);
    const fontFamilyParams = parseCssFontFamily(parameters.value);

    if (!fontFamilyParams) {
        console.error(`Error when parse font family variable ${cssVariable}`);
        return;
    }

    theme.typography.fontFamilies[key] = fontFamilyParams;
};

const applyTextVariable = (
    theme: GravityTheme,
    cssVariable: string,
    parameters: ValueWithReference,
) => {
    const parseResult = parseTextCssVariable(cssVariable);

    if (!parseResult) {
        console.error(`Error when parse text variable ${cssVariable}`);
        return;
    }

    if ('variant' in parseResult) {
        const {property, variant} = parseResult;
        theme.typography.variants[variant][property] = parameters.value;
    } else {
        const {group, property} = parseResult;
        if (property === 'font-family') {
            const cssReference = parameters.ref;
            if (cssReference) {
                if (!isFontCssVariable(cssReference)) {
                    throw Error(
                        `Text group font-family can reference only to font-families. ${cssReference} is not gravity font-family`,
                    );
                }

                theme.typography.groups[group][property] = getKeyFromCssFontVariable(cssReference);
            } else {
                theme.typography.groups[group][property] = parameters.value;
            }
        } else {
            theme.typography.groups[group][property] = parameters.value;
        }
    }
};

const applyBorderRadiusVariable = (
    theme: GravityTheme,
    cssVariable: string,
    parameters: ValueWithReference,
) => {
    const size = getSizeFromCssBorderSizeVariable(cssVariable);

    if (!size) {
        console.error(`Error when parse border radius variable ${cssVariable}`);
        return;
    }

    theme.borders[size] = parameters.value;
};

/*
Input object format: {
    '--g-color-brand-heavy': {
        dark: { value: '', ref: '' }
        light: { value: '', ref: '' }
    },
    '--g-color-text-base': {
        dark: { value: '', ref: '' }
        light: { value: '', ref: '' }
    },
}
*/
/**
 * Parses a JSON theme into a GravityTheme object.
 * @param input - The JSON theme to parse
 * @returns Parsed GravityTheme object
 */
export function parseJSON(input: JsonTheme): GravityTheme {
    const theme = cloneDeep(DEFAULT_THEME);

    for (const [variable, parameters] of Object.entries(input)) {
        if (isIllustrationColorCssVariable(variable)) {
            if (!isThemizedValueWithReference(parameters)) {
                console.error(`Incorrect options format for variable ${variable}. Skip`);
                continue;
            }

            applyIllustrationColorVariable(theme, variable, parameters);
        } else if (isColorCssVariable(variable)) {
            if (!isThemizedValueWithReference(parameters)) {
                console.error(`Incorrect options format for variable ${variable}. Skip`);
                continue;
            }

            if (isPrivateColorCssVariable(variable)) {
                applyPrivateColorVariable(theme, variable, parameters);
            } else if (isUtilityColorCssVariable(variable)) {
                applyUtilityColorVariable(theme, variable, parameters);
            } else {
                console.error(`Unsupported color css variable ${variable}. Skip`);
            }
        } else if (isFontCssVariable(variable)) {
            if (isValueWithReference(parameters)) {
                applyFontVariable(theme, variable, parameters);
            } else {
                console.error(`Incorrect options format for variable ${variable}. Skip`);
            }
        } else if (isTextCssVariable(variable)) {
            if (isValueWithReference(parameters)) {
                applyTextVariable(theme, variable, parameters);
            } else {
                console.error(`Incorrect options format for variable ${variable}. Skip`);
            }
        } else if (isBorderRadiusCssVariable(variable)) {
            if (isValueWithReference(parameters)) {
                applyBorderRadiusVariable(theme, variable, parameters);
            } else {
                console.error(`Incorrect options format for variable ${variable}. Skip`);
            }
        } else {
            console.error(`Unsupported css variable ${variable}. Skip`);
        }
    }

    theme.utilityColors = replaceReferencesInUtilityColors(
        theme.utilityColors,
        theme.privateColors,
    );

    if (theme.libraries?.illustrations) {
        theme.libraries.illustrations = replaceReferencesInIllustrationColors(
            theme.libraries.illustrations,
            theme.privateColors,
            theme.utilityColors,
        );
    }

    theme.baseColors = restoreBaseColorsFromPrivateColors(theme.baseColors, theme.privateColors);

    return theme;
}
