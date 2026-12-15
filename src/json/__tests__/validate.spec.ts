import {Ajv} from 'ajv';
import {cloneDeep} from 'lodash-es';
import {DEFAULT_THEME} from '../../constants.js';
import {updateBaseColor} from '../../utils.js';
import {generateJSON} from '../generate.js';
import {createJsonThemeSchema, getJsonThemeVariableKind} from '../schema.js';
import {validateJSON} from '../validate.js';

const color = (light: string, dark = light, ref?: string) => ({
    light: ref ? {value: light, ref} : {value: light},
    dark: ref ? {value: dark, ref} : {value: dark},
});

const codes = (input: unknown) => validateJSON(input).errors.map(({code}) => code);

describe('validateJSON', () => {
    it('accepts the full default theme', () => {
        const json = generateJSON({theme: DEFAULT_THEME, libraries: ['illustrations']});

        expect(validateJSON(json)).toEqual({valid: true, errors: []});
        // The theme read back from a file has no `ref: undefined` keys
        expect(validateJSON(JSON.parse(JSON.stringify(json))).valid).toBe(true);
    });

    it('accepts compact themes made with ignoreDefaultValues', () => {
        expect(validateJSON({}).valid).toBe(true);

        const theme = updateBaseColor({
            theme: cloneDeep(DEFAULT_THEME),
            colorToken: 'brand',
            value: {light: 'rgb(0, 120, 255)', dark: 'rgb(80, 160, 255)'},
        });
        const json = generateJSON({theme, ignoreDefaultValues: true});

        expect(Object.keys(json).length).toBeGreaterThan(0);
        expect(validateJSON(json)).toEqual({valid: true, errors: []});
    });

    it('accepts a reference to a variable of the default theme', () => {
        const result = validateJSON({
            '--g-color-text-link': color('rgb(255 190 92)', undefined, '--g-color-base-brand'),
            '--g-text-body-font-family': {value: 'monospace', ref: '--g-font-family-monospace'},
        });

        expect(result).toEqual({valid: true, errors: []});
    });

    it.each([null, undefined, 'theme', 42, []])('rejects %p as a theme', (input) => {
        expect(codes(input)).toEqual(['invalid-theme']);
    });

    it('rejects unknown variables', () => {
        const result = validateJSON({
            '--g-color-text-primry': color('red'),
            '--g-spacing-1': {value: '4px'},
            '--g-color-private-brand-555': color('red'),
            '--g-text-body-4-font-size': {value: '13px'},
            '--g-border-radius-xxl': {value: '13px'},
            '--gil-color-object': color('red'),
        });

        expect(result.valid).toBe(false);
        expect(result.errors.map(({code, variable}) => [code, variable])).toEqual([
            ['unknown-variable', '--g-color-text-primry'],
            ['unknown-variable', '--g-spacing-1'],
            ['unknown-variable', '--g-color-private-brand-555'],
            ['unknown-variable', '--g-text-body-4-font-size'],
            ['unknown-variable', '--g-border-radius-xxl'],
            ['unknown-variable', '--gil-color-object'],
        ]);
    });

    it.each([
        ['a color without themes', {'--g-color-base-brand': {value: 'red'}}],
        ['a color with one theme', {'--g-color-base-brand': {light: {value: 'red'}}}],
        [
            'a color with an extra theme',
            {'--g-color-base-brand': {...color('red'), contrast: {value: 'red'}}},
        ],
        [
            'a color with an extra field',
            {'--g-color-base-brand': {light: {value: 'red', alpha: 1}, dark: {value: 'red'}}},
        ],
        [
            'a color with a non-string value',
            {'--g-color-base-brand': {light: {value: 1}, dark: {value: 'red'}}},
        ],
        ['a themized plain value', {'--g-border-radius-m': color('6px')}],
        ['a plain value with a reference', {'--g-border-radius-m': {value: '6px', ref: '--x'}}],
        ['a non-string plain value', {'--g-text-body-font-weight': {value: 400}}],
        ['a string instead of an entry', {'--g-font-family-sans': 'Inter'}],
        ['a non-string reference', {'--g-text-body-font-family': {value: 'Inter', ref: 1}}],
    ])('rejects %s', (_name, input) => {
        expect(codes(input)).toEqual(['invalid-entry']);
    });

    it('rejects values that are not colors', () => {
        const result = validateJSON({
            '--g-color-base-brand': {light: {value: 'url(https://example.com)'}, dark: {value: ''}},
        });

        expect(result.errors).toEqual([
            {
                code: 'invalid-color',
                variable: '--g-color-base-brand',
                theme: 'light',
                message: expect.stringContaining('is not a color'),
            },
        ]);
    });

    it('rejects references of a wrong kind', () => {
        expect(
            codes({
                '--g-color-base-brand': color('red', undefined, '--g-font-family-sans'),
                '--g-color-text-link': color('red', undefined, '--gil-color-object-base'),
                '--g-text-body-font-family': {value: 'Inter', ref: '--g-color-base-brand'},
            }),
        ).toEqual([
            'invalid-reference',
            'invalid-reference',
            'invalid-reference',
            'invalid-reference',
            'invalid-reference',
        ]);
    });

    it('rejects references to missing variables', () => {
        const result = validateJSON({
            '--g-color-base-brand': {
                light: {value: 'red', ref: '--g-color-private-nope-500'},
                dark: {value: 'red'},
            },
            '--g-text-body-font-family': {value: 'Inter', ref: '--g-font-family-nope'},
        });

        expect(result.errors.map(({code, variable, theme}) => [code, variable, theme])).toEqual([
            ['missing-reference', '--g-color-base-brand', 'light'],
            ['missing-reference', '--g-text-body-font-family', undefined],
        ]);
    });

    it('accepts references to variables added by the theme', () => {
        const result = validateJSON({
            '--g-color-private-nope-500': color('red'),
            '--g-color-base-brand': color('red', undefined, '--g-color-private-nope-500'),
            '--g-font-family-nope': {value: "'Nope'"},
            '--g-text-body-font-family': {value: "'Nope'", ref: '--g-font-family-nope'},
        });

        expect(result).toEqual({valid: true, errors: []});
    });

    it('rejects circular references', () => {
        const result = validateJSON({
            '--g-color-text-link': color('red', undefined, '--g-color-text-link-hover'),
            '--g-color-text-link-hover': color('red', undefined, '--g-color-text-link'),
            // Leads into the cycle but is not a part of it
            '--g-color-text-brand': color('red', undefined, '--g-color-text-link'),
            '--g-color-base-brand': color('red', undefined, '--g-color-base-brand'),
        });

        expect(result.errors.map(({code, variable, theme}) => [code, variable, theme])).toEqual([
            ['circular-reference', '--g-color-text-link', 'light'],
            ['circular-reference', '--g-color-text-link', 'dark'],
            ['circular-reference', '--g-color-text-link-hover', 'light'],
            ['circular-reference', '--g-color-text-link-hover', 'dark'],
            ['circular-reference', '--g-color-base-brand', 'light'],
            ['circular-reference', '--g-color-base-brand', 'dark'],
        ]);
    });

    it('finds a cycle that goes through the default theme', () => {
        // In the default theme --g-color-text-primary refers to --g-color-text-dark-primary (light)
        const result = validateJSON({
            '--g-color-text-dark-primary': color('red', undefined, '--g-color-text-primary'),
        });

        expect(result.errors.map(({code, variable, theme}) => [code, variable, theme])).toEqual([
            ['circular-reference', '--g-color-text-dark-primary', 'light'],
        ]);
    });

    describe('internal references in value', () => {
        it('accepts references that parseJSON resolves', () => {
            expect(
                codes({
                    '--g-color-base-brand': color('private.blue.550-solid'),
                    '--g-color-base-selection': color('utility.base-brand'),
                    '--gil-color-object-base': color('private.yellow.550-solid'),
                }),
            ).toEqual([]);
        });

        it('rejects a reference to a missing private color', () => {
            expect(codes({'--g-color-base-brand': color('private.unknown.550-solid')})).toEqual([
                'missing-reference',
                'missing-reference',
            ]);
        });

        it('rejects a malformed reference', () => {
            expect(
                codes({
                    '--g-color-base-brand': color('private.brand.wrong'),
                    '--g-color-base-selection': color('utility.wrong'),
                }),
            ).toEqual(['invalid-color', 'invalid-color', 'invalid-color', 'invalid-color']);
        });

        it('rejects a reference in a private color', () => {
            expect(
                codes({'--g-color-private-brand-550-solid': color('private.blue.550-solid')}),
            ).toEqual(['invalid-color', 'invalid-color']);
        });

        it('finds a cycle', () => {
            expect(
                codes({
                    '--g-color-base-brand': color('utility.base-selection'),
                    '--g-color-base-selection': color('utility.base-brand'),
                }),
            ).toEqual([
                'circular-reference',
                'circular-reference',
                'circular-reference',
                'circular-reference',
            ]);
        });
    });
});

describe('createJsonThemeSchema', () => {
    const schema = createJsonThemeSchema();
    const validateBySchema = new Ajv({allErrors: true}).compile(schema);

    it('lists every variable that generateJSON exports', () => {
        const json = generateJSON({theme: DEFAULT_THEME, libraries: ['illustrations']});
        const unknown = Object.keys(json).filter((variable) => !getJsonThemeVariableKind(variable));

        expect(unknown).toEqual([]);
        expect(validateBySchema(JSON.parse(JSON.stringify(json)))).toBe(true);
    });

    // The structural rules of validateJSON are written by hand, this keeps them equal to the schema
    it.each([
        ['empty theme', {}, true],
        ['utility color', {'--g-color-base-brand': color('red')}, true],
        ['private color', {'--g-color-private-my-color-550-solid': color('red')}, true],
        [
            'private color with opaque token',
            {'--g-color-private-white-opaque-150': color('red')},
            true,
        ],
        ['illustration color', {'--gil-color-object-base': color('red')}, true],
        ['custom font family', {'--g-font-family-additional-font-1': {value: "'Inter'"}}, true],
        ['text variant', {'--g-text-code-inline-3-line-height': {value: '20px'}}, true],
        ['text group weight', {'--g-text-header-font-weight': {value: '600'}}, true],
        [
            'text group font with reference',
            {'--g-text-body-font-family': {value: "'Inter'", ref: '--g-font-family-sans'}},
            true,
        ],
        ['border radius', {'--g-border-radius-xl': {value: '10px'}}, true],
        [
            'color reference',
            {'--g-color-base-brand': color('red', undefined, '--g-color-private-blue-550-solid')},
            true,
        ],
        ['typo in a utility color', {'--g-color-text-primry': color('red')}, false],
        ['unknown private token', {'--g-color-private-brand-555': color('red')}, false],
        ['private color without a name', {'--g-color-private-550': color('red')}, false],
        ['font family without a name', {'--g-font-family-': {value: "'Inter'"}}, false],
        ['unknown prefix', {'--g-spacing-1': {value: '4px'}}, false],
        ['not a css variable', {$schema: {value: './theme.schema.json'}}, false],
        ['color without themes', {'--g-color-base-brand': {value: 'red'}}, false],
        ['color with one theme', {'--g-color-base-brand': {dark: {value: 'red'}}}, false],
        [
            'color with an extra field',
            {'--g-color-base-brand': {light: {value: 'red', a: 1}, dark: {value: 'red'}}},
            false,
        ],
        ['themized plain value', {'--g-border-radius-m': color('6px')}, false],
        ['plain value with reference', {'--g-border-radius-m': {value: '6px', ref: '--x'}}, false],
        [
            'font family with reference',
            {'--g-font-family-sans': {value: "'Inter'", ref: '--g-font-family-monospace'}},
            false,
        ],
        ['number value', {'--g-text-body-font-weight': {value: 400}}, false],
        ['entry is a string', {'--g-font-family-sans': 'Inter'}, false],
        ['entry is an array', {'--g-border-radius-m': ['6px']}, false],
        [
            'color reference to a font',
            {'--g-color-base-brand': color('red', undefined, '--g-font-family-sans')},
            false,
        ],
        [
            'font reference to a color',
            {'--g-text-body-font-family': {value: "'Inter'", ref: '--g-color-base-brand'}},
            false,
        ],
    ])('agrees with validateJSON on %s', (_name, input, expected) => {
        expect(validateBySchema(input)).toBe(expected);
        expect(validateJSON(input).valid).toBe(expected);
    });
});
