/** Send a Library mutation to the background and surface storage failures. */
export async function requestLibraryWrite(action, fields) {
  const response = await chrome.runtime.sendMessage({ action, ...fields });
  if (!response || response.error) throw new Error(response?.error || 'Library write interrupted');
  return response;
}
