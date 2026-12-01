import type { RemoteSession } from '../../shared/remote-session.js';

/** QEMU's built-in VNC server (Windows sandbox VMs) names its desktop "QEMU" or "QEMU (<vm name>)". */
export function isQemuServer(session: RemoteSession): boolean {
	return session.transport === 'vnc' && /^QEMU(?: \(|$)/.test(session.serverName ?? '');
}

export const QEMU_CLIPBOARD_NOTE =
	'This live view is served by QEMU. QEMU passes the clipboard to the VM only through a clipboard agent in the VM, and Threat.Zone sandbox VMs have none: the VM clipboard does not change, and no VM clipboard text comes back.';
