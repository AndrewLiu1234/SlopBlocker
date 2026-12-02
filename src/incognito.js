// "Allow in Incognito" can only be switched on by the user, so the popup links straight to the toggle.

/** The extension's own details page, where the "Allow in Incognito" toggle is. */
export const incognitoSettingsUrl = (extensionId) => `chrome://extensions/?id=${extensionId}`;

/** Show the reminder only when Chrome says for sure that incognito access is off. */
export const shouldShowIncognitoNote = (allowed) => allowed === false;
