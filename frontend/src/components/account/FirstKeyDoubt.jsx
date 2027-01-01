/** What "Is this your first time?" must add when the account's passkey may make its key (`doubtAbout`, B-040). */
export default function FirstKeyDoubt({ doubt }) {
  if (doubt === 'later-passkey') {
    return (
      <p className="action-sheet__warn action-sheet__warn--below-text">
        This passkey is not the one your account was made with. The first passkey may hold your encryption key, or make it
        by itself. If you still have it, sign in with it and do not create a key here. A key you create here is a second,
        different one.
      </p>
    )
  }
  if (doubt === 'no-mark') {
    return (
      <p className="action-sheet__warn action-sheet__warn--below-text">
        Your passkey provider did not tell us whether this passkey makes your encryption key by itself. If the app said so
        when you created the account, do not create a key here. It would be a second, different one. Use the device or
        browser where you created the account, or restore the key from its phrase.
      </p>
    )
  }
  return null
}
