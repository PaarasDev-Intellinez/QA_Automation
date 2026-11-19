// Step-by-step console output for headless runs (DevKit live output and CLI).
//
// Every line is prefixed with the time elapsed since the test started, and
// each step prints a STEP / PASS / FAIL line so the tester can always see
// which part of the flow is executing and where a failure happened.
//
// Never pass credentials, OTPs, client IDs, candidate emails or any other
// run input to these functions.

import { test } from '@playwright/test';

const RULE = '='.repeat(64);

const seconds = startedAt => `${((Date.now() - startedAt) / 1000).toFixed(1)}s`;

/**
 * @param {string} title  Script name shown in the header and summary.
 */
export function createRunLog(title) {
    const startedAt = Date.now();
    let stepCount = 0;

    const write = text => console.log(`[${seconds(startedAt).padStart(7)}] ${text}`);

    return {
        /** Prints the run header, e.g. start({ Target: baseURL, Mode: 'DevKit' }). */
        start(details = {}) {
            console.log('');
            console.log(RULE);
            console.log(` ${title}`);
            for (const [label, value] of Object.entries(details)) {
                console.log(`   ${label.padEnd(8)}: ${value}`);
            }
            console.log(RULE);
        },

        /**
         * Runs one numbered step. Also wrapped in test.step so a failure is
         * attributed to the step in Playwright's error output.
         * @template T
         * @param {string} name
         * @param {() => Promise<T>} body
         * @returns {Promise<T>}
         */
        async step(name, body) {
            const number = ++stepCount;
            const stepStartedAt = Date.now();

            console.log('');
            write(`STEP ${number}: ${name}`);

            try {
                const result = await test.step(name, body);
                write(`  PASS  step ${number} completed in ${seconds(stepStartedAt)}`);
                return result;
            } catch (error) {
                write(`  FAIL  step ${number} "${name}" failed after ${seconds(stepStartedAt)} (error details follow below)`);
                throw error;
            }
        },

        /** Progress detail inside the current step. */
        info(message) {
            write(`    - ${message}`);
        },

        /** Non-fatal problem worth the tester's attention. */
        warn(message) {
            write(`    ! WARNING: ${message}`);
        },

        /** Prints the final summary. Call only when the whole flow succeeded. */
        finish(note) {
            console.log('');
            console.log(RULE);
            console.log(` RESULT: PASSED - ${title}`);
            console.log(`   ${stepCount} step(s) completed in ${seconds(startedAt)}`);
            if (note) console.log(`   ${note}`);
            console.log(RULE);
        }
    };
}
