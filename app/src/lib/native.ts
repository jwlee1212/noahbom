type Message = { type: 'ready' | 'close' } | { type: 'saved'; scanId: string };
interface ScanBridge { postMessage(message: Message): Promise<unknown> }

export const scanBridge = (window as Window & {
  webkit?: { messageHandlers?: { noahScan?: ScanBridge } };
}).webkit?.messageHandlers?.noahScan;
