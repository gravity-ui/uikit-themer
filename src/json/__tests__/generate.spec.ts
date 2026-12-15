import {cloneDeep} from 'lodash-es';
import {DEFAULT_THEME} from '../../constants.js';
import {generateJSON} from '../generate.js';
import {parseJSON} from '../parse.js';
import {validateJSON} from '../validate.js';
import {
    updateUtilityColor,
    updateBaseColor,
    createInternalPrivateColorReference,
    createInternalUtilityColorReference,
} from '../../utils.js';

describe('generateJSON', () => {
    it('generate full theme', async () => {
        const result = generateJSON({theme: DEFAULT_THEME});
        expect(result).toMatchSnapshot();
    });

    it('generate only changed variables', async () => {
        const newTheme = cloneDeep(DEFAULT_THEME);
        newTheme.typography.variants['body-1']['font-size'] = '200px';
        newTheme.utilityColors['text-link-hover'] = {
            light: {
                value: 'red',
            },
            dark: {
                value: 'blue',
            },
        };
        const result = generateJSON({theme: newTheme});
        expect(result).toMatchSnapshot();
    });

    it('generate when add new base color', async () => {
        let newTheme = cloneDeep(DEFAULT_THEME);
        newTheme = updateBaseColor({
            theme: newTheme,
            colorToken: 'brand',
            themeVariant: 'light',
            value: 'rgb(233, 233, 233)',
        });

        newTheme = updateBaseColor({
            theme: newTheme,
            colorToken: 'custom',
            value: {
                light: 'rgb(255,255,255)',
                dark: 'rgb(253,255,23)',
            },
        });
        const result = generateJSON({theme: newTheme});
        expect(result).toMatchSnapshot();
    });

    it('generate when set reference in utility colors', async () => {
        let newTheme = cloneDeep(DEFAULT_THEME);
        newTheme = updateUtilityColor({
            theme: newTheme,
            colorToken: 'text-link-hover',
            themeVariant: 'light',
            value: createInternalPrivateColorReference('red', '500-solid'),
        });

        newTheme = updateUtilityColor({
            theme: newTheme,
            colorToken: 'base-float-medium',
            themeVariant: 'dark',
            value: createInternalUtilityColorReference('base-background'),
        });

        const result = generateJSON({theme: newTheme});
        expect(result).toMatchSnapshot();
    });

    it('generate with illustrations library', async () => {
        const result = generateJSON({theme: DEFAULT_THEME, libraries: ['illustrations']});
        expect(result).toMatchSnapshot();
    });

    it('generate with illustrations  when set reference in utility colors', async () => {
        const newTheme = cloneDeep(DEFAULT_THEME);
        if (newTheme.libraries?.illustrations) {
            newTheme.libraries.illustrations['object-base'] = {
                light: {
                    ref: createInternalUtilityColorReference('text-info'),
                    value: 'rgb(52, 139, 220))',
                },
                dark: {
                    ref: createInternalUtilityColorReference('text-info'),
                    value: 'rgb(52, 139, 220))',
                },
            };
        }
        const result = generateJSON({
            theme: newTheme,
            libraries: ['illustrations'],
        });
        expect(result).toMatchSnapshot();
    });

    describe('ignoreDefaultValues', () => {
        it('returns an empty object for the default theme', async () => {
            expect(generateJSON({theme: DEFAULT_THEME, ignoreDefaultValues: true})).toEqual({});
            expect(
                generateJSON({
                    theme: DEFAULT_THEME,
                    ignoreDefaultValues: true,
                    libraries: ['illustrations'],
                }),
            ).toEqual({});
        });

        it('returns only changed variables', async () => {
            const newTheme = cloneDeep(DEFAULT_THEME);
            newTheme.typography.variants['body-1']['font-size'] = '200px';
            newTheme.borders.m = '20px';
            newTheme.utilityColors['text-link-hover'] = {
                light: {
                    value: 'red',
                },
                dark: {
                    value: 'blue',
                },
            };

            expect(generateJSON({theme: newTheme, ignoreDefaultValues: true})).toEqual({
                '--g-text-body-1-font-size': {value: '200px'},
                '--g-border-radius-m': {value: '20px'},
                '--g-color-text-link-hover': {
                    light: {value: 'red'},
                    dark: {value: 'blue'},
                },
            });
        });

        it('exports both variants when only one of them is changed', async () => {
            const newTheme = updateUtilityColor({
                theme: cloneDeep(DEFAULT_THEME),
                colorToken: 'text-link-hover',
                themeVariant: 'light',
                value: 'red',
            });

            const full = generateJSON({theme: newTheme});

            expect(generateJSON({theme: newTheme, ignoreDefaultValues: true})).toEqual({
                '--g-color-text-link-hover': full['--g-color-text-link-hover'],
            });
        });

        it('exports font family together with text groups that resolve it', async () => {
            const newTheme = cloneDeep(DEFAULT_THEME);
            newTheme.typography.fontFamilies.sans = {
                mainFont: 'SF Pro Text',
                fallbackFonts: ['Arial'],
            };

            const result = generateJSON({theme: newTheme, ignoreDefaultValues: true});

            expect(result['--g-font-family-sans']).toEqual({value: "'SF Pro Text', 'Arial'"});
            expect(Object.keys(result).every((key) => key.includes('font-family'))).toBe(true);
            expect(result['--g-font-family-monospace']).toBeUndefined();
        });

        it('exports changed and new base colors without untouched ones', async () => {
            let newTheme = updateBaseColor({
                theme: cloneDeep(DEFAULT_THEME),
                colorToken: 'brand',
                themeVariant: 'light',
                value: 'rgb(233, 233, 233)',
            });
            newTheme = updateBaseColor({
                theme: newTheme,
                colorToken: 'custom',
                value: {
                    light: 'rgb(255,255,255)',
                    dark: 'rgb(253,255,23)',
                },
            });

            const result = generateJSON({theme: newTheme, ignoreDefaultValues: true});
            const keys = Object.keys(result);

            expect(keys.some((key) => key.startsWith('--g-color-private-brand-'))).toBe(true);
            expect(keys.some((key) => key.startsWith('--g-color-private-custom-'))).toBe(true);
            expect(keys.some((key) => key.startsWith('--g-color-private-orange-'))).toBe(false);
            expect(keys.some((key) => key.startsWith('--g-text-'))).toBe(false);
            expect(keys.length).toBeLessThan(Object.keys(generateJSON({theme: newTheme})).length);
        });

        it('exports changed illustration colors only when the library is requested', async () => {
            const newTheme = cloneDeep(DEFAULT_THEME);
            if (newTheme.libraries?.illustrations) {
                newTheme.libraries.illustrations['object-base'] = {
                    light: {value: 'rgb(1, 2, 3)'},
                    dark: {value: 'rgb(4, 5, 6)'},
                };
            }

            expect(generateJSON({theme: newTheme, ignoreDefaultValues: true})).toEqual({});
            expect(
                generateJSON({
                    theme: newTheme,
                    ignoreDefaultValues: true,
                    libraries: ['illustrations'],
                }),
            ).toEqual({
                '--gil-color-object-base': {
                    light: {value: 'rgb(1, 2, 3)'},
                    dark: {value: 'rgb(4, 5, 6)'},
                },
            });
        });

        it('is parsed back to the same theme as the full export', async () => {
            let newTheme = updateBaseColor({
                theme: cloneDeep(DEFAULT_THEME),
                colorToken: 'brand',
                value: {
                    light: 'rgb(203, 255, 92)',
                    dark: 'rgb(203, 255, 92)',
                },
            });
            newTheme = updateUtilityColor({
                theme: newTheme,
                colorToken: 'base-background',
                themeVariant: 'dark',
                value: 'rgb(20, 20, 20)',
            });
            newTheme = updateUtilityColor({
                theme: newTheme,
                colorToken: 'text-link-hover',
                themeVariant: 'light',
                value: createInternalPrivateColorReference('red', '500-solid'),
            });
            newTheme.typography.variants['body-1']['font-size'] = '14px';
            newTheme.borders.m = '10px';

            const full = generateJSON({theme: newTheme, libraries: ['illustrations']});
            const compact = generateJSON({
                theme: newTheme,
                libraries: ['illustrations'],
                ignoreDefaultValues: true,
            });

            expect(Object.keys(compact).length).toBeLessThan(Object.keys(full).length);
            // parseJSON keeps font-weight from the input as a string, while DEFAULT_THEME
            // stores it as a number, so compare the themes by their full exports.
            expect(generateJSON({theme: parseJSON(compact), libraries: ['illustrations']})).toEqual(
                generateJSON({theme: parseJSON(full), libraries: ['illustrations']}),
            );
        });
    });

    it('resolves internal references kept in value', () => {
        let theme = updateUtilityColor({
            theme: DEFAULT_THEME,
            colorToken: 'text-link-hover',
            themeVariant: 'light',
            value: createInternalPrivateColorReference('red', '500-solid'),
        });
        theme = updateUtilityColor({
            theme,
            colorToken: 'base-float-medium',
            themeVariant: 'dark',
            value: createInternalUtilityColorReference('base-background'),
        });

        const result = generateJSON({theme, ignoreDefaultValues: true});

        expect(result['--g-color-text-link-hover']).toEqual({
            light: {
                value: DEFAULT_THEME.privateColors.red?.light['500-solid']?.value,
                ref: '--g-color-private-red-500-solid',
            },
            dark: generateJSON({theme: DEFAULT_THEME})['--g-color-text-link-hover']?.dark,
        });
        expect(result['--g-color-base-float-medium']).toMatchObject({
            dark: {
                value: DEFAULT_THEME.utilityColors['base-background'].dark.value,
                ref: '--g-color-base-background',
            },
        });
        expect(validateJSON(result)).toEqual({valid: true, errors: []});
        expect(generateJSON({theme: parseJSON(result), ignoreDefaultValues: true})).toEqual(result);
    });
});
