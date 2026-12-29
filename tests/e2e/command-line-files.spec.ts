import { test, expect } from "@playwright/test";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { ElectronApplication } from "playwright";
import { launchApp, closeApp } from "./helpers/app_launcher";
import { waitForProcessing } from "./helpers/wait_for_processing";
import { createFixtureDir } from "../helpers/fixture_copier";

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

test.describe("Command-line files", () => {
	let app: ElectronApplication | undefined;

	test.afterEach(async () => {
		if (app) await closeApp(app);
		app = undefined;
	});

	test("files passed at launch are listed and cleaned once each", async () => {
		const { dir, copyFixtures, cleanup } = createFixtureDir();
		try {
			const fileArgs = copyFixtures(["sample.jpg", "sample.png"]);
			const launched = await launchApp({ fileArgs });
			app = launched.app;

			await waitForProcessing(launched.window, { expectedFiles: 2 });

			await expect(launched.window.locator(".file-table__row")).toHaveCount(2);
			// Two originals plus exactly one cleaned copy of each.
			expect(fs.readdirSync(dir)).toHaveLength(4);
		} finally {
			cleanup();
		}
	});

	test("launching without files shows the empty state", async () => {
		const launched = await launchApp();
		app = launched.app;

		await expect(launched.window.locator(".empty-state")).toBeVisible();
		await expect(launched.window.locator(".file-table__row")).toHaveCount(0);
	});

	test("files passed to a second launch are added to the running window", async () => {
		const { dir, copyFixture, cleanup } = createFixtureDir();
		try {
			const filePath = copyFixture("sample.jpg");
			const launched = await launchApp();
			app = launched.app;
			const executable = await app.evaluate(() => process.execPath);

			await execFileAsync(
				executable,
				[REPO_ROOT, `--user-data-dir=${launched.userDataDir}`, filePath],
				// Development builds resolve .resources/ from the working directory.
				{ cwd: REPO_ROOT, env: { ...process.env, NODE_ENV: "development" } },
			);

			await waitForProcessing(launched.window);
			await expect(launched.window.locator(".file-table__row")).toHaveCount(1);
			expect(fs.readdirSync(dir)).toHaveLength(2);
		} finally {
			cleanup();
		}
	});
});
