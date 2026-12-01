export type RemoteSessionState = 'connecting' | 'connected' | 'disconnected' | 'error';

export type ImageFormat = 'png' | 'jpeg';

export interface ScreenSize {
	width: number;
	height: number;
}

export interface Region {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface RemoteSessionConfig {
	sessionId: string;
	host: string;
	port: number;
}

/**
 * Surface of a live-view session (VncClient). Tool handlers use this interface, so the tests can
 * inject a fake client.
 */
export interface RemoteSession {
	readonly config: RemoteSessionConfig;
	readonly state: RemoteSessionState;
	readonly screenSize: ScreenSize | null;
	/** Desktop name from the VNC ServerInit (QEMU: "QEMU (<vm name>)"); null before the connect. */
	readonly serverName: string | null;

	connect(): Promise<void>;
	disconnect(): void;
	/** Calls the listener when the remote side ends a connected session (socket end or error). */
	onClose(listener: () => void): void;

	screenshot(format?: ImageFormat, region?: Region, quality?: number): Promise<Buffer>;
	waitForRect(timeoutMs: number): Promise<boolean>;
	/**
	 * Raw RGBA pixels of the latest frame, for change detection.
	 * `refresh` asks the server for a full frame first.
	 */
	capturePixels(region?: Region, refresh?: boolean): Promise<Buffer>;

	sendKey(keysym: number, down: boolean): void;
	sendPointer(x: number, y: number, buttonMask: number): void;

	requestFramebufferUpdate(incremental: boolean): void;
}
