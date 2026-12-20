const {
  withAppBuildGradle,
  withGradleProperties,
} = require('expo/config-plugins');

const APK_NAME_MARKER = '// Custom APK output name for Daily Vasool Book';
const CMAKE_PATH_MARKER = 'DCMAKE_OBJECT_PATH_MAX=248';

function withApkName(config, options = {}) {
  const baseName = options.name || 'Daily Vasool Book';

  config = withGradleProperties(config, (modConfig) => {
    const props = modConfig.modResults;
    const minifyProp = props.find(
      (item) =>
        item.type === 'property' &&
        item.key === 'android.enableMinifyInReleaseBuilds'
    );
    if (minifyProp) {
      minifyProp.value = 'false';
    } else {
      props.push({
        type: 'property',
        key: 'android.enableMinifyInReleaseBuilds',
        value: 'false',
      });
    }
    return modConfig;
  });

  return withAppBuildGradle(config, (modConfig) => {
    let contents = modConfig.modResults.contents;

    if (!contents.includes(CMAKE_PATH_MARKER)) {
      const cmakeBlock = [
        `        // Must be >= ~230 so (dir_len + 32-char MD5 + filename) fits and CMake hashes deep paths under 260 chars`,
        `        externalNativeBuild {`,
        `            cmake {`,
        `                arguments.add("-DCMAKE_OBJECT_PATH_MAX=248")`,
        `            }`,
        `        }`,
      ].join('\n');
      const buildConfigAnchor =
        '        buildConfigField "String", "REACT_NATIVE_RELEASE_LEVEL", "\\"\\${findProperty(\'reactNativeReleaseLevel\') ?: \'stable\'}\\""';
      if (contents.includes(buildConfigAnchor)) {
        contents = contents.replace(
          buildConfigAnchor,
          `${buildConfigAnchor}\n\n${cmakeBlock}`
        );
      } else {
        contents = contents.replace(
          /(defaultConfig\s*\{[\s\S]*?)(\n    \})/,
          `$1\n\n${cmakeBlock}$2`
        );
      }
    }

    if (!contents.includes(APK_NAME_MARKER)) {
      const snippet = [
        `    ${APK_NAME_MARKER}`,
        `    applicationVariants.all { variant ->`,
        `        variant.outputs.all { output ->`,
        `            def suffix = variant.buildType.name == "release" ? "" : "-\${variant.buildType.name}"`,
        `            outputFileName = "${baseName}\${suffix}.apk"`,
        `        }`,
        `    }`,
      ].join('\n');

      const anchor = '    androidResources {';
      if (contents.includes(anchor)) {
        contents = contents.replace(anchor, `${snippet}\n${anchor}`);
      } else {
        contents = contents.replace(/(\nandroid\s*\{)/, `$1\n${snippet}`);
      }
    }

    modConfig.modResults.contents = contents;
    return modConfig;
  });
}

module.exports = withApkName;
