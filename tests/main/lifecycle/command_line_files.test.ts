import path from "node:path";
import { pathToFileURL } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

const appMock = vi.hoisted(() => ({
	hasSingleInstanceLock: vi.fn(() => true),
}));
vi.mock("electron", () => ({ app: appMock }));

import type { BrowserWindow } from "electron";
import {
	addFilesToWindow,
	filePathsFromArgv,
	launchFilePaths,
} from "../../../src/main/lifecycle/command_line_files";

const workingDirectory = path.resolve("/photos");

function parse(args: string[], isDefaultApp = false): string[] {
	return filePathsFromArgv({
		argv: ["exifcleaner", ...args],
		workingDirectory,
		isDefaultApp,
	});
}

describe("filePathsFromArgv", () => {
	it("returns nothing when no files are passed", () => {
		expect(parse([])).toEqual([]);
		expect(parse(["."], true)).toEqual([]);
	});

	it("resolves relative paths against the caller's working directory", () => {
		expect(parse(["a.jpg", "sub/b.png"])).toEqual([
			path.join(workingDirectory, "a.jpg"),
			path.join(workingDirectory, "sub", "b.png"),
		]);
	});

	it("keeps absolute paths", () => {
		const absolute = path.resolve("/elsewhere/a.jpg");
		expect(parse([absolute])).toEqual([absolute]);
	});

	it("ignores switches", () => {
		expect(parse(["--no-sandbox", "a.jpg", "--open-file"])).toEqual([
			path.join(workingDirectory, "a.jpg"),
		]);
	});

	it("treats everything after -- as a file", () => {
		expect(parse(["--no-sandbox", "--", "-a.jpg"])).toEqual([
			path.join(workingDirectory, "-a.jpg"),
		]);
	});

	it("never treats the app path as input when run through electron", () => {
		expect(parse(["--inspect=0", ".", "a.jpg"], true)).toEqual([
			path.join(workingDirectory, "a.jpg"),
		]);
		expect(parse([".", "--", "a.jpg"], true)).toEqual([
			path.join(workingDirectory, "a.jpg"),
		]);
	});

	it("decodes file URIs passed by desktop launchers", () => {
		const filePath = path.resolve("/photos/休日 1.jpg");
		expect(parse([pathToFileURL(filePath).href])).toEqual([filePath]);
	});

	it("drops an unusable argument without losing the others", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		expect(parse(["file:///bad%2Fname.jpg", "x\ny.jpg", "", "a.jpg"])).toEqual([
			path.join(workingDirectory, "a.jpg"),
		]);
	});
});

describe("launchFilePaths", () => {
	it("leaves the files to the running instance when this one is quitting", () => {
		const originalArgv = process.argv;
		process.argv = ["exifcleaner", path.resolve("/a.jpg")];
		try {
			expect(launchFilePaths()).toEqual([path.resolve("/a.jpg")]);
			appMock.hasSingleInstanceLock.mockReturnValueOnce(false);
			expect(launchFilePaths()).toEqual([]);
		} finally {
			process.argv = originalArgv;
		}
	});
});

describe("addFilesToWindow", () => {
	const webContents = {
		getURL: vi.fn(() => "file:///index.html"),
		isLoadingMainFrame: vi.fn(() => false),
		once: vi.fn(),
		send: vi.fn(),
	};
	const browserWindow = { webContents } as unknown as BrowserWindow;

	beforeEach(() => vi.clearAllMocks());

	it("sends files immediately to a loaded window", () => {
		addFilesToWindow({ browserWindow, filePaths: ["/a.jpg"] });
		expect(webContents.send).toHaveBeenCalledWith("file-open-add-files", [
			"/a.jpg",
		]);
	});

	it("waits for a loading window before sending", () => {
		webContents.isLoadingMainFrame.mockReturnValueOnce(true);
		addFilesToWindow({ browserWindow, filePaths: ["/a.jpg"] });
		expect(webContents.send).not.toHaveBeenCalled();

		const [event, send] = webContents.once.mock.calls[0] as [
			string,
			() => void,
		];
		expect(event).toBe("did-finish-load");
		send();
		expect(webContents.send).toHaveBeenCalledOnce();
	});

	it("sends nothing when there are no files", () => {
		addFilesToWindow({ browserWindow, filePaths: [] });
		expect(webContents.send).not.toHaveBeenCalled();
		expect(webContents.once).not.toHaveBeenCalled();
	});
});
