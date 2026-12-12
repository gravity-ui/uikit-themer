#!/usr/bin/env node

// This script is used to generate the JSON Schema of the JSON theme format.
// The schema is built from the constants of the library, so it never goes out of sync with them.

import {writeFile} from 'fs/promises';
import {fileURLToPath} from 'url';
import {dirname, join} from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const schemaPath = join(__dirname, '../dist/theme.schema.json');

async function generateJsonSchema() {
    try {
        const {createJsonThemeSchema} = await import('../dist/index.js');

        await writeFile(
            schemaPath,
            JSON.stringify(createJsonThemeSchema(), null, 2) + '\n',
            'utf8',
        );

        // eslint-disable-next-line no-undef
        console.log('✅ File dist/theme.schema.json generated');
    } catch (error) {
        // eslint-disable-next-line no-undef
        console.error('❌ Error generating JSON schema:', error);
        // eslint-disable-next-line no-undef
        console.error('💡 Make sure the project is compiled: npm run build');
        // eslint-disable-next-line no-undef
        process.exit(1);
    }
}

generateJsonSchema();
