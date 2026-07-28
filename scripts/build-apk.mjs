/**
 * Build the debug APK (ADR 010).
 *
 * Run after `npm run android:sync`, which is what `npm run android:apk` does.
 *
 * This exists because two things about the Gradle build are environment-shaped
 * rather than project-shaped, and both fail in ways that read as bugs:
 *
 * 1. **Capacitor 8 compiles against a Java 21 toolchain.** A machine with only
 *    JDK 17 on PATH — which is a perfectly normal Android setup — fails with
 *    "Cannot find a Java installation ... matching languageVersion=21", naming
 *    a version the developer never asked for. Android Studio ships a JBR that
 *    is already 21, so the fix is almost always "use the one you have", and
 *    that is worth doing automatically rather than documenting.
 *
 * 2. **The wrapper cannot be invoked by bare name on Windows.** `cd android &&
 *    gradlew` relies on cmd searching the current directory, which is disabled
 *    on some machines (`NoDefaultCurrentDirectoryInExePath`), and the error —
 *    "'gradlew' is not recognized" — suggests Gradle is missing when it is
 *    sitting right there. An explicit path avoids the question.
 *
 * The JDK path is deliberately *searched for* rather than written into
 * `gradle.properties`: that file is committed, and a hard-coded
 * `C:\Program Files\...` in it would break on any other machine.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const MINIMUM_JAVA = 21;
const isWindows = process.platform === 'win32';
const exe = (dir) => join(dir, 'bin', isWindows ? 'java.exe' : 'java');

/** The major version a JDK reports, or null if it is not a usable JDK. */
function versionOf(home) {
  if (!home || !existsSync(exe(home))) return null;

  const result = spawnSync(exe(home), ['-version'], { encoding: 'utf8' });
  // `java -version` writes to stderr. It has done so since Java 1.0 and the
  // one release that changed it changed back.
  const match = /version "(\d+)/.exec(`${result.stderr}${result.stdout}`);
  return match ? Number(match[1]) : null;
}

/**
 * Where a Java 21 might be, most-preferred first.
 *
 * JAVA_HOME leads: if it has been set deliberately, that choice should win over
 * anything found by guessing.
 */
function* candidates() {
  yield process.env.JAVA_HOME;

  if (isWindows) {
    yield 'C:\\Program Files\\Android\\Android Studio\\jbr';
    yield 'C:\\Program Files\\Android\\Android Studio Preview\\jbr';

    for (const root of ['C:\\Program Files\\Java', 'C:\\Program Files\\Eclipse Adoptium']) {
      if (!existsSync(root)) continue;
      for (const entry of readdirSync(root)) yield join(root, entry);
    }
  } else {
    yield '/Applications/Android Studio.app/Contents/jbr/Contents/Home';
    yield '/usr/lib/jvm/java-21-openjdk';
  }
}

function findJdk() {
  for (const home of candidates()) {
    const version = versionOf(home);
    if (version !== null && version >= MINIMUM_JAVA) return { home, version };
  }
  return null;
}

const jdk = findJdk();

if (!jdk) {
  console.error(
    `\nNo Java ${MINIMUM_JAVA} or newer found, which Capacitor 8 needs to compile.\n\n` +
      'Android Studio bundles one — installing it is the least fiddly fix.\n' +
      'If you have a JDK elsewhere, point JAVA_HOME at it and run this again.\n\n' +
      'Looked in:\n' +
      [...candidates()]
        .filter(Boolean)
        .map((path) => `  ${path}${versionOf(path) ? ` (Java ${versionOf(path)})` : ''}`)
        .join('\n'),
  );
  process.exit(1);
}

console.log(`Building with Java ${jdk.version} from ${jdk.home}\n`);

const wrapper = join('android', isWindows ? 'gradlew.bat' : 'gradlew');
const args = ['assembleDebug', '-p', 'android'];
const options = { stdio: 'inherit', env: { ...process.env, JAVA_HOME: jdk.home } };

/*
 * Windows needs a shell to run a `.bat`, and Node deprecates passing a separate
 * args array alongside `shell: true` — the args are concatenated rather than
 * escaped. So the command is pre-joined and quoted there, and run with no shell
 * at all everywhere else.
 */
const build = isWindows
  ? spawnSync(`"${wrapper}" ${args.join(' ')}`, { ...options, shell: true })
  : spawnSync(wrapper, args, options);

if (build.status !== 0) process.exit(build.status ?? 1);

const apk = join('android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
console.log(existsSync(apk) ? `\nAPK: ${apk}` : '\nGradle succeeded but no APK was found.');
