import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, type BrowserWindow } from "electron";
import { IPC_CHANNELS, logError } from "../../common";

function toFilePath(argument: string, workingDirectory: string): string | null {
	// Linux desktop entries are packaged with `%U`, so launchers pass file:// URIs.
	if (!/^file:\/\//iu.test(argument)) {
		return path.resolve(workingDirectory, argument);
	}
	try {
		return fileURLToPath(argument);
	} catch (error: unknown) {
		logError("command-line-files", error);
		return null;
	}
}

export function filePathsFromArgv({
	argv,
	workingDirectory,
	isDefaultApp,
}: {
	argv: readonly string[];
	workingDirectory: string;
	isDefaultApp: boolean;
}): string[] {
	const args = argv.slice(1);
	const separator = args.indexOf("--");
	const beforeSeparator = separator === -1 ? args : args.slice(0, separator);
	const afterSeparator = separator === -1 ? [] : args.slice(separator + 1);
	const positional = [
		...beforeSeparator.filter((arg) => !arg.startsWith("-")),
		...afterSeparator,
	];

	// Under `electron <app>` the first positional is the app itself. Treating it as
	// input would recursively clean the project directory.
	const inputs = isDefaultApp ? positional.slice(1) : positional;

	return (
		inputs
			.filter((arg) => arg !== "")
			.map((arg) => toFilePath(arg, workingDirectory))
			.filter((filePath) => filePath !== null)
			// One path with a line break would make folder:classify reject the whole batch.
			.filter((filePath) => !/[\r\n]/u.test(filePath))
	);
}

export function launchFilePaths(): string[] {
	// A process that lost the single-instance lock is quitting; the running instance
	// receives these files through "second-instance" and must be the only one to clean them.
	if (!app.hasSingleInstanceLock()) return [];
	return filePathsFromArgv({
		argv: process.argv,
		workingDirectory: process.cwd(),
		isDefaultApp: process.defaultApp === true,
	});
}

export function addFilesToWindow({
	browserWindow,
	filePaths,
}: {
	browserWindow: BrowserWindow;
	filePaths: string[];
}): void {
	if (filePaths.length === 0) return;

	const { webContents } = browserWindow;
	const send = (): void =>
		webContents.send(IPC_CHANNELS.FILE_OPEN_ADD_FILES, filePaths);

	// Messages sent before the preload script has run are lost.
	if (webContents.getURL() === "" || webContents.isLoadingMainFrame()) {
		webContents.once("did-finish-load", send);
	} else {
		send();
	}
}
