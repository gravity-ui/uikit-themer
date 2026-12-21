import {cloneDeep} from 'lodash-es';
import {DEFAULT_THEME} from '../constants.js';
import {THEME_VARIANTS, type GravityTheme, type ThemeVariant} from '../types.js';
import {
    isIllustrationColorCssVariable,
    getIllustrationColorTypeFromCssVariable,
    replaceReferencesInIllustrationColors,
} from '../libraries/illustrations/utils.js';
import {
    isPrivateColorCssVariable,
    isUtilityColorCssVariable,
    getUtilityColorTypeFromCssVariable,
    parsePrivateColorCssVariable,
    replaceReferencesInUtilityColors,
    restoreBaseColorsFromPrivateColors,
    isColorCssVariable,
    parseCssReferenceVariable,
    createInternalColorReference,
} from '../utils.js';
import {
    parseCssFontFamily,
    isFontCssVariable,
    isTextCssVariable,
    getKeyFromCssFontVariable,
    parseTextCssVariable,
} from '../typography/utils.js';
import {getSizeFromCssBorderSizeVariable, isBorderRadiusCssVariable} from '../borders/utils.js';

function parseThemeTokens(cssString: string) {
    const tokens: Record<ThemeVariant | 'root', Record<string, string>> = {
        root: {},
        light: {},
        dark: {},
        'light-hc': {},
        'dark-hc': {},
    };

    // Single regex for .g-root, .g-root_theme_light, .g-root_theme_dark, .g-root_theme_light-hc and .g-root_theme_dark-hc
    const regex = /\.g-root(?:_theme_(light-hc|dark-hc|light|dark))?\s*{([^}]*)}/g;

    let match;
    while ((match = regex.exec(cssString)) !== null) {
        const [_, themeName, properties] = match;

        // Determine type: if themeName is undefined, then it is .g-root
        const tokenType = themeName || 'root';

        if (!properties) {
            continue;
        }

        const propRegex = /(--[\w-]+):\s*([^;]+);/g;
        let propMatch;
        while ((propMatch = propRegex.exec(properties)) !== null) {
            const [__, propName, propValue] = propMatch;
            if (!propName || !propValue) {
                continue;
            }
            tokens[tokenType as ThemeVariant | 'root'][propName] = propValue.trim();
        }
    }

    return tokens;
}

const applyPrivateColorVariable = (
    theme: GravityTheme,
    themeType: ThemeVariant,
    cssVariable: string,
    value: string,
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

        if (!theme.privateColors[mainColorToken][themeType]) {
            theme.privateColors[mainColorToken][themeType] = {};
        }

        theme.privateColors[mainColorToken][themeType]![privateColorToken] = {
            value,
        };
    } catch (error) {
        console.error(error);
        return;
    }
};

const applyUtilityColorVariable = (
    theme: GravityTheme,
    themeType: ThemeVariant,
    cssVariable: string,
    value: string,
) => {
    const utilityColorType = getUtilityColorTypeFromCssVariable(cssVariable);

    if (!utilityColorType) {
        console.error(`Error when parse utility variable ${cssVariable}`);
        return;
    }

    let newValue = value;
    let ref: string | undefined;

    const refCssVariable = parseCssReferenceVariable(value);

    if (refCssVariable) {
        const internalColorReference = createInternalColorReference(refCssVariable);
        if (internalColorReference) {
            newValue = internalColorReference;
            ref = refCssVariable;
        }
    }

    theme.utilityColors[utilityColorType][themeType] = {value: newValue, ref};
};

const applyIllustrationColorVariable = (
    theme: GravityTheme,
    themeType: ThemeVariant,
    cssVariable: string,
    value: string,
) => {
    const illustrationColorType = getIllustrationColorTypeFromCssVariable(cssVariable);

    if (!illustrationColorType) {
        console.error(`Error when parse illustration variable ${cssVariable}`);
        return;
    }

    if (!theme.libraries?.illustrations) {
        return;
    }

    let newValue = value;
    let ref: string | undefined;

    const refCssVariable = parseCssReferenceVariable(value);

    if (refCssVariable) {
        const internalColorReference = createInternalColorReference(refCssVariable);
        if (internalColorReference) {
            newValue = internalColorReference;
            ref = refCssVariable;
        }
    }

    theme.libraries.illustrations[illustrationColorType][themeType] = {value: newValue, ref};
};

const applyFontVariable = (theme: GravityTheme, cssVariable: string, value: string) => {
    const fontParams = parseCssFontFamily(value);

    if (!fontParams) {
        console.error(`Can't parse font variable ${cssVariable}`);
        return;
    }

    const key = getKeyFromCssFontVariable(cssVariable);

    theme.typography.fontFamilies[key] = {
        ...theme.typography.fontFamilies[key],
        mainFont: fontParams.mainFont,
        fallbackFonts: fontParams.fallbackFonts,
    };
};

const applyTextVariable = (theme: GravityTheme, cssVariable: string, value: string) => {
    const parseResult = parseTextCssVariable(cssVariable);

    if (!parseResult) {
        console.error(`Can't parse text variable ${cssVariable}`);
        return;
    }

    if ('variant' in parseResult) {
        const {variant, property} = parseResult;
        theme.typography.variants[variant][property] = value;
    } else {
        const {group, property} = parseResult;
        if (property === 'font-family') {
            const cssReference = parseCssReferenceVariable(value);
            if (cssReference) {
                if (!isFontCssVariable(cssReference)) {
                    throw Error(
                        `Text group font-family can reference only to font-families. ${cssReference} is not gravity font-family`,
                    );
                }

                theme.typography.groups[group][property] = getKeyFromCssFontVariable(cssReference);
            } else {
                theme.typography.groups[group][property] = value;
            }
        } else {
            theme.typography.groups[group][property] = value;
        }
    }
};

const applyBorderRadiusVariable = (theme: GravityTheme, cssVariable: string, value: string) => {
    const size = getSizeFromCssBorderSizeVariable(cssVariable);

    if (!size) {
        console.error(`Error when parse border radius variable ${cssVariable}`);
        return;
    }

    theme.borders[size] = value;
};

/*
Input CSS string format:
.g-root_theme_light {
    --g-color-private-brand-50: rgba(203,255,92,0.1);
    --g-color-base-brand-hover: var(--g-color-private-brand-600-solid);
}

.g-root_theme_dark {
    --g-color-private-brand-50: rgba(203,255,92,0.1);
    --g-color-base-brand-hover: var(--g-color-private-brand-650-solid);
}
*/
/**
 * Parses a CSS string into a GravityTheme object.
 * @param cssString - The CSS string to parse
 * @returns Parsed GravityTheme object
 */
export function parseCSS(cssString: string): GravityTheme {
    const themeTokens = parseThemeTokens(cssString);
    const theme = cloneDeep(DEFAULT_THEME);

    // Process global variables from .g-root
    for (const [variable, value] of Object.entries(themeTokens.root)) {
        if (isFontCssVariable(variable)) {
            applyFontVariable(theme, variable, value);
        } else if (isTextCssVariable(variable)) {
            applyTextVariable(theme, variable, value);
        } else if (isBorderRadiusCssVariable(variable)) {
            applyBorderRadiusVariable(theme, variable, value);
        } else {
            console.error(`Unsupported css variable in .g-root: ${variable}. Skip`);
        }
    }

    // Process variables for specific themes
    for (const themeType of THEME_VARIANTS) {
        for (const token of Object.entries(themeTokens[themeType]) as [string, string][]) {
            const [variable, value] = token;

            if (isIllustrationColorCssVariable(variable)) {
                applyIllustrationColorVariable(theme, themeType, variable, value);
            } else if (isColorCssVariable(variable)) {
                if (isPrivateColorCssVariable(variable)) {
                    applyPrivateColorVariable(theme, themeType, variable, value);
                } else if (isUtilityColorCssVariable(variable)) {
                    applyUtilityColorVariable(theme, themeType, variable, value);
                } else {
                    console.error(
                        `Unsupported css variable in .g-root_theme_${themeType}: ${variable}. Skip`,
                    );
                }
            } else {
                console.error(
                    `Unsupported css variable in .g-root_theme_${themeType}: ${variable}. Skip`,
                );
            }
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
