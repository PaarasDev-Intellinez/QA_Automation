// @ts-check
// DevKit report reporter: a sanitized, structured run report for DevKit report history.
//
// DevKit adds this reporter next to `list` for its runs only
// (--reporter=list,./reporters/devkit-reporter.js). It writes NO files. At the start and
// end of the run it prints one framed line to stdout:
//
//     ##devkit-report <type> <base64 JSON>
//
// DevKit removes these lines from the live output, masks every run secret it knows in the
// decoded strings (the same redaction it applies to the console), and only then stores the
// report. Standalone runs never load this reporter.
//
// What the report deliberately leaves out, because Playwright records typed values in it:
//   - step parameters, attachments, screenshots, traces and test stdout/stderr;
//   - the value in input step titles (`Fill "<value>"`, `Type`, `Press`, `Insert`,
//     `Key down/up`), which are reduced to the action name.
// Error messages are kept (they explain failures); DevKit redacts known values in them.

const MARKER = '##devkit-report';
const MAX_STEPS_PER_TEST = 1500;
const MAX_STEP_DEPTH = 8;
const MAX_TEXT = 4000;
const MAX_ERROR_TEXT = 8000;

// Playwright API step titles that carry a typed value or key.
const INPUT_STEP_TITLE = /^(Fill|Type|Press|Insert|Key down|Key up)\s*"/;

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

const clean = (text, max = MAX_TEXT) => {
    const value = String(text ?? '').replace(ANSI, '');
    return value.length > max ? `${value.slice(0, max)} ...` : value;
};

function stepTitle(step) {
    if (step.category === 'pw:api') {
        const match = INPUT_STEP_TITLE.exec(step.title);
        if (match) return `${match[1]} [value hidden]`;
    }
    return clean(step.title, 500);
}

class DevKitReporter {
    constructor() {
        /** @type {any[]} */
        this.tests = [];
        this.rootDir = '';
    }

    printsToStdio() {
        // The list reporter owns the console; this one prints only its framed lines.
        return false;
    }

    emit(type, payload) {
        const json = JSON.stringify({ type, version: 1, ...payload });
        process.stdout.write(`\n${MARKER} ${type} ${Buffer.from(json, 'utf8').toString('base64')}\n`);
    }

    onBegin(config, suite) {
        this.rootDir = config.rootDir || '';
        const project = config.projects[0];
        const use = /** @type {any} */ (project?.use) || {};
        this.emit('begin', {
            playwrightVersion: config.version,
            baseURL: typeof use.baseURL === 'string' ? use.baseURL : null,
            project: project?.name || null,
            browser: use.defaultBrowserType || use.browserName || null,
            workers: config.workers,
            totalTests: suite.allTests().length
        });
    }

    onTestEnd(test, result) {
        let stepCount = 0;
        const mapSteps = (steps, depth) => {
            const mapped = [];
            for (const step of steps) {
                // Fixture and hook steps are setup noise unless they failed.
                if ((step.category === 'fixture' || step.category === 'hook') && !step.error) continue;
                if (stepCount >= MAX_STEPS_PER_TEST) break;
                stepCount++;
                mapped.push({
                    title: stepTitle(step),
                    category: step.category,
                    duration: Math.max(0, Math.round(step.duration)),
                    error: step.error ? clean(step.error.message || step.error.value, 1000) : null,
                    steps: depth < MAX_STEP_DEPTH ? mapSteps(step.steps || [], depth + 1) : []
                });
            }
            return mapped;
        };

        const relativeFile = file => {
            if (!file) return null;
            const normalized = file.replace(/\\/g, '/');
            const root = this.rootDir.replace(/\\/g, '/');
            return root && normalized.startsWith(root) ? normalized.slice(root.length).replace(/^\//, '') : normalized.split('/').pop();
        };

        this.tests.push({
            title: clean(test.title, 500),
            titlePath: test.titlePath().filter(Boolean).slice(1).map(t => clean(t, 300)),
            file: relativeFile(test.location?.file),
            line: test.location?.line ?? null,
            project: test.parent?.project()?.name || null,
            status: result.status,
            expectedStatus: test.expectedStatus,
            outcome: test.outcome(),
            duration: Math.max(0, Math.round(result.duration)),
            retry: result.retry,
            startTime: result.startTime ? result.startTime.toISOString() : null,
            errors: (result.errors || []).map(error => ({
                message: clean(error.message || error.value || 'Unknown error', MAX_ERROR_TEXT),
                location: error.location ? `${relativeFile(error.location.file)}:${error.location.line}:${error.location.column}` : null
            })),
            steps: mapSteps(result.steps || [], 0)
        });
    }

    onEnd(result) {
        this.emit('end', {
            status: result.status,
            startTime: result.startTime ? result.startTime.toISOString() : null,
            duration: Math.max(0, Math.round(result.duration)),
            tests: this.tests
        });
    }
}

module.exports = DevKitReporter;
