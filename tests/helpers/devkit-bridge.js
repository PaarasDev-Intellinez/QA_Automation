// DevKit runtime-input and OTP bridge for Playwright specs.
//
// When DevKit QA Automation starts a run it creates a one-connection Windows
// named pipe and passes only two values to the Playwright process:
//   DEVKIT_BRIDGE_PIPE   pipe name, "devkit-qa-<32 hex chars>"
//   DEVKIT_BRIDGE_TOKEN  per-run secret, 64 hex chars
// Credentials and the OTP are never placed in environment variables, CLI
// arguments or files; they travel over the pipe and stay in memory.
//
// Protocol (docs/PROJECT_CONTEXT.md §5.3): one JSON object per UTF-8 line,
// max 4 KB per line, every message carries "v":1 and an "id" that the reply
// echoes, and only one request is outstanding at a time.
//   -> {"v":1,"id":1,"type":"hello","token":"<token>"}
//   <- {"v":1,"id":1,"ok":true,"otpTimeoutMs":300000}
//   -> {"v":1,"id":2,"type":"inputs"}
//   <- {"v":1,"id":2,"ok":true,"inputs":{"username":"...","password":"..."}}
//   -> {"v":1,"id":3,"type":"otp"}
//   <- {"v":1,"id":3,"ok":true,"otp":"123456"}            (held until submitted)
// Failure replies: {"v":1,"id":N,"ok":false,"error":"<code>"} where code is
// e.g. invalid_token, already_delivered, already_requested, otp_timeout, cancelled.
//
// Without the bridge variables (standalone local run) inputs come from .env
// and MFA cannot be completed. A partially configured bridge always fails;
// it is never treated as a standalone run.
//
// Nothing in this module logs or throws credential, OTP or token values.

import net from 'node:net';
import { test } from '@playwright/test';

const PROTOCOL_VERSION = 1;
const MAX_LINE_BYTES = 4096;
const PIPE_NAME_PATTERN = /^devkit-qa-[0-9a-f]{32}$/;
const TOKEN_PATTERN = /^[0-9a-f]{64}$/;
const INPUT_NAME_PATTERN = /^[a-zA-Z][a-zA-Z0-9]*$/;
const ERROR_CODE_PATTERN = /^[a-z_]{1,40}$/;
const OTP_PATTERN = /^\d{6}$/;

const CONNECT_TIMEOUT_MS = 10000;
const REPLY_TIMEOUT_MS = 30000;
const DEFAULT_OTP_TIMEOUT_MS = 5 * 60 * 1000;
const MIN_OTP_TIMEOUT_MS = 10 * 1000;
const MAX_OTP_TIMEOUT_MS = 30 * 60 * 1000;
// Extra time on top of DevKit's OTP timeout so DevKit's otp_timeout reply
// arrives before the client-side guard or the Playwright test timeout fires.
const OTP_HEADROOM_MS = 30000;

// Standalone local runs read these .env variables (existing names).
const STANDALONE_ENV_VARS = Object.freeze({
    username: 'PL_USERNAME',
    password: 'PL_PASSWORD',
    clientId: 'CLIENT_ID',
    candidateEmail: 'Candidate'
});

// ---- Capture bridge configuration at module load ---------------------------
//
// The Playwright runner must keep the variables so the worker it spawns
// inherits them. Inside the worker (TEST_WORKER_INDEX is set) they are
// captured here and removed from process.env before any test runs, so the
// browser Playwright launches later, and any other child process, never
// receives them.

const isWorkerProcess = process.env.TEST_WORKER_INDEX !== undefined;
const rawPipe = process.env.DEVKIT_BRIDGE_PIPE;
const rawToken = process.env.DEVKIT_BRIDGE_TOKEN;

let bridgeConfig = null;
let bridgeConfigError = null;

if (rawPipe || rawToken) {
    if (!rawPipe || !rawToken) {
        bridgeConfigError =
            'DevKit bridge is partially configured: both DEVKIT_BRIDGE_PIPE and ' +
            'DEVKIT_BRIDGE_TOKEN are required. Start the run from DevKit, or unset both for a standalone run.';
    } else if (!PIPE_NAME_PATTERN.test(rawPipe)) {
        bridgeConfigError = 'DEVKIT_BRIDGE_PIPE has an invalid format.';
    } else if (!TOKEN_PATTERN.test(rawToken)) {
        bridgeConfigError = 'DEVKIT_BRIDGE_TOKEN has an invalid format.';
    } else {
        bridgeConfig = { pipePath: `\\\\.\\pipe\\${rawPipe}`, token: rawToken };
    }
}

if (isWorkerProcess) {
    delete process.env.DEVKIT_BRIDGE_PIPE;
    delete process.env.DEVKIT_BRIDGE_TOKEN;

    // DevKit runs must use DevKit-supplied inputs only: drop any .env
    // credentials that dotenv loaded so they never reach the browser either.
    if (bridgeConfig) {
        for (const envVar of Object.values(STANDALONE_ENV_VARS)) {
            delete process.env[envVar];
        }
    }
}

// ---- Errors ----------------------------------------------------------------

class BridgeError extends Error {
    constructor(message, code) {
        super(message);
        this.name = 'DevKitBridgeError';
        this.code = code;
    }
}

function safeCode(value) {
    return typeof value === 'string' && ERROR_CODE_PATTERN.test(value) ? value : 'unknown';
}

// ---- Pipe connection -------------------------------------------------------

class BridgeConnection {
    constructor(socket) {
        this._socket = socket;
        this._buffer = Buffer.alloc(0);
        this._pending = null;
        this._nextId = 1;
        this._closed = false;
        this.otpTimeoutMs = DEFAULT_OTP_TIMEOUT_MS;

        socket.on('data', chunk => this._onData(chunk));
        socket.on('error', () => this._onClose('disconnected'));
        socket.on('close', () => this._onClose('disconnected'));
        socket.unref(); // only keep the worker alive while a request is pending
    }

    request(type, timeoutMs, extra = {}) {
        if (this._closed) {
            return Promise.reject(new BridgeError('The DevKit bridge connection is closed.', 'disconnected'));
        }
        if (this._pending) {
            return Promise.reject(new BridgeError('Another DevKit bridge request is already in progress.', 'busy'));
        }

        const id = this._nextId++;
        const line = JSON.stringify({ v: PROTOCOL_VERSION, id, type, ...extra }) + '\n';
        if (Buffer.byteLength(line, 'utf8') > MAX_LINE_BYTES) {
            return Promise.reject(new BridgeError('DevKit bridge request is too large.', 'protocol_error'));
        }

        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this._fail(new BridgeError('Timed out waiting for a reply from DevKit.', 'reply_timeout'));
            }, timeoutMs);

            this._pending = { id, resolve, reject, timer };
            this._socket.ref();
            this._socket.write(line);
        });
    }

    close() {
        this._closed = true;
        this._socket.destroy();
    }

    _onData(chunk) {
        this._buffer = Buffer.concat([this._buffer, chunk]);

        let newline;
        while ((newline = this._buffer.indexOf(0x0a)) !== -1) {
            const lineBytes = this._buffer.subarray(0, newline);
            this._buffer = this._buffer.subarray(newline + 1);
            if (lineBytes.length > MAX_LINE_BYTES) {
                return this._protocolError();
            }
            this._onLine(lineBytes.toString('utf8'));
            if (this._closed) return;
        }

        if (this._buffer.length > MAX_LINE_BYTES) {
            this._protocolError();
        }
    }

    _onLine(line) {
        let message;
        try {
            message = JSON.parse(line);
        } catch {
            return this._protocolError(); // never echo the raw line
        }

        const pending = this._pending;
        if (!pending || message === null || typeof message !== 'object' ||
            message.v !== PROTOCOL_VERSION || message.id !== pending.id) {
            return this._protocolError();
        }

        this._settle();
        pending.resolve(message);
    }

    _protocolError() {
        this._fail(new BridgeError('DevKit bridge sent an invalid message.', 'protocol_error'));
    }

    _fail(error) {
        const pending = this._pending;
        this._settle();
        this.close();
        if (pending) pending.reject(error);
    }

    _onClose(code) {
        this._closed = true;
        const pending = this._pending;
        this._settle();
        if (pending) {
            pending.reject(new BridgeError('The DevKit bridge disconnected.', code));
        }
    }

    _settle() {
        if (this._pending) {
            clearTimeout(this._pending.timer);
            this._pending = null;
        }
        if (!this._socket.destroyed) this._socket.unref();
    }
}

// One connection per worker; the pipe accepts a single client and is never reused.
let connectionPromise = null;

function getConnection() {
    if (!connectionPromise) {
        connectionPromise = openConnection();
    }
    return connectionPromise;
}

async function openConnection() {
    const config = bridgeConfig;
    const token = config.token;
    config.token = null; // the token is only needed for the handshake

    const socket = await new Promise((resolve, reject) => {
        const s = net.createConnection(config.pipePath);
        const timer = setTimeout(() => {
            s.destroy();
            reject(new BridgeError('Timed out connecting to the DevKit bridge.', 'connect_timeout'));
        }, CONNECT_TIMEOUT_MS);
        s.once('connect', () => {
            clearTimeout(timer);
            resolve(s);
        });
        s.once('error', () => {
            clearTimeout(timer);
            reject(new BridgeError('Could not connect to the DevKit bridge.', 'connect_failed'));
        });
    });

    const connection = new BridgeConnection(socket);
    const reply = await connection.request('hello', CONNECT_TIMEOUT_MS, { token });

    if (reply.ok !== true) {
        connection.close();
        throw new BridgeError(`DevKit bridge rejected the handshake (${safeCode(reply.error)}).`, safeCode(reply.error));
    }

    const otpTimeoutMs = reply.otpTimeoutMs;
    if (Number.isInteger(otpTimeoutMs) && otpTimeoutMs >= MIN_OTP_TIMEOUT_MS && otpTimeoutMs <= MAX_OTP_TIMEOUT_MS) {
        connection.otpTimeoutMs = otpTimeoutMs;
    }

    return connection;
}

// ---- Public API ------------------------------------------------------------

/**
 * True when the run was started by DevKit with a valid bridge configuration;
 * false for a standalone local run. Throws when the bridge is only partially
 * or invalidly configured, so a broken DevKit run never passes as standalone.
 */
export function isDevKitRun() {
    if (bridgeConfigError) {
        throw new BridgeError(bridgeConfigError, 'bridge_misconfigured');
    }
    return bridgeConfig !== null;
}

/**
 * Returns the requested runtime inputs, e.g. getRunInputs('username', 'password').
 * DevKit run: requested once through the bridge (DevKit rejects a second request).
 * Standalone run: read from .env. Every requested input is required.
 * Callers must not log the returned values.
 * @param {...string} names
 * @returns {Promise<Readonly<Record<string, string>>>}
 */
export async function getRunInputs(...names) {
    if (names.length === 0 || new Set(names).size !== names.length ||
        !names.every(name => typeof name === 'string' && INPUT_NAME_PATTERN.test(name))) {
        throw new BridgeError('getRunInputs requires one or more distinct input names.', 'bad_arguments');
    }

    const result = {};
    const missing = [];

    if (!isDevKitRun()) {
        for (const name of names) {
            const envVar = STANDALONE_ENV_VARS[name];
            if (!envVar) {
                throw new BridgeError(`Input "${name}" has no standalone .env mapping.`, 'unknown_input');
            }
            const value = process.env[envVar];
            if (typeof value === 'string' && value.length > 0) result[name] = value;
            else missing.push(envVar);
        }
        if (missing.length > 0) {
            throw new BridgeError(`Missing required value(s) in the .env file: ${missing.join(', ')}.`, 'missing_inputs');
        }
        return Object.freeze(result);
    }

    const connection = await getConnection();
    const reply = await connection.request('inputs', REPLY_TIMEOUT_MS);

    if (reply.ok !== true) {
        const code = safeCode(reply.error);
        if (code === 'already_delivered') {
            throw new BridgeError('Runtime inputs were already delivered for this run and can only be requested once.', code);
        }
        throw new BridgeError(`DevKit refused the runtime inputs request (${code}).`, code);
    }

    const inputs = reply.inputs;
    if (inputs === null || typeof inputs !== 'object' || Array.isArray(inputs)) {
        throw new BridgeError('DevKit sent runtime inputs in an unexpected format.', 'protocol_error');
    }

    for (const name of names) {
        const value = Object.prototype.hasOwnProperty.call(inputs, name) ? inputs[name] : undefined;
        if (typeof value === 'string' && value.length > 0) result[name] = value;
        else missing.push(name);
    }
    if (missing.length > 0) {
        throw new BridgeError(`DevKit did not supply required input(s): ${missing.join(', ')}.`, 'missing_inputs');
    }

    return Object.freeze(result);
}

/**
 * Asks DevKit for the MFA one-time code and waits until the operator submits
 * it, DevKit's OTP timeout expires, or the run is cancelled. Extends the
 * current test's timeout to cover the wait. Never logs the OTP.
 * @returns {Promise<string>}
 */
export async function waitForOtp() {
    if (!isDevKitRun()) {
        throw new BridgeError(
            'MFA verification is required, but this is a standalone run. ' +
            'The OTP can only be supplied when the test is started from DevKit QA Automation.',
            'standalone_mfa'
        );
    }

    const connection = await getConnection();
    const waitMs = connection.otpTimeoutMs + OTP_HEADROOM_MS;

    const info = test.info();
    if (info.timeout > 0) {
        info.setTimeout(info.timeout + waitMs);
    }

    console.log('MFA verification required. Waiting for the OTP to be entered in DevKit.');

    let reply;
    try {
        reply = await connection.request('otp', waitMs);
    } catch (error) {
        if (error.code === 'reply_timeout') {
            throw new BridgeError('Timed out waiting for the OTP to be entered in DevKit.', 'otp_timeout');
        }
        if (error.code === 'disconnected') {
            throw new BridgeError('The DevKit bridge disconnected while waiting for the OTP.', 'disconnected');
        }
        throw error;
    }

    if (reply.ok !== true) {
        const code = safeCode(reply.error);
        if (code === 'otp_timeout') {
            throw new BridgeError('Timed out waiting for the OTP to be entered in DevKit.', code);
        }
        if (code === 'cancelled') {
            throw new BridgeError('The run was cancelled while waiting for the OTP.', code);
        }
        if (code === 'already_requested') {
            throw new BridgeError('The OTP was already requested for this run.', code);
        }
        throw new BridgeError(`DevKit refused the OTP request (${code}).`, code);
    }

    if (typeof reply.otp !== 'string' || !OTP_PATTERN.test(reply.otp)) {
        throw new BridgeError('DevKit returned an OTP in an unexpected format.', 'protocol_error');
    }

    console.log('OTP received. Continuing.');
    return reply.otp;
}
