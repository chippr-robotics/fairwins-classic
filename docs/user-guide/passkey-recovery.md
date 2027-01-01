# Recovering access to a passkey account

Your FairWins passkey account is **self-custodial**: only your registered
controllers (passkeys and any linked wallet) can move funds or change who
controls the account. FairWins holds nothing and can neither move your funds
nor restore access — by design (spec 041, FR-006/FR-021).

## The three recovery paths (no FairWins involvement in any of them)

1. **Synced passkey** — if your platform syncs passkeys (iCloud Keychain,
   Google Password Manager), sign in on any device in that ecosystem:
   *Connect Wallet → Passkey*. The platform picker offers your synced
   credential and you land in the same account — same address, funds,
   membership, history.
2. **Second passkey** — if you added another passkey (a second device or a
   hardware security key) under *Account → Devices & controllers*, sign in
   with it the same way. You can then remove the lost device's passkey — the
   removal is enforced on-chain, so the lost credential can sign nothing.
3. **Linked wallet** — if you linked an external wallet as a controller,
   connect that wallet normally; it can operate the account and register a
   replacement passkey.

## If you had none of the above

A single device-bound passkey with no sync, no second passkey, and no linked
wallet is unrecoverable when the device is lost — the app warns about exactly
this at account creation, first funding, and membership purchase, and keeps
warning until a second controller exists.

## After recovering

- Remove the lost device's passkey (*Devices & controllers → Remove*).
- Add a fresh backup controller so you're never one device away from loss.
- **Your encryption key does not follow your passkey.** It is saved only in
  the browser or app where you first set it up. It opens your Bitcoin wallet,
  your encrypted backup and your private wager terms. Moving to a new device
  recovers your account and the funds in it, but not those three. A new device
  tells you this; it does not create a second key unless you say it is your
  first time. Write the key down before you need it (next section).
- **The exception is a new account whose passkey makes its encryption key.** The
  app told you so when you created the account, and *Recovery → Encryption key
  phrase* says so too. On another device that passkey opens the same key. FairWins
  first looks for signs that you now use a different key, and asks you if it finds
  nothing to compare with. Three things to know:
  - Anyone who has that passkey can open your Bitcoin wallet, and any encrypted data
    they can get. Removing the passkey from your account does not undo that. If someone
    else may have it, move your bitcoin out.
  - Only the account's first passkey can do this. One you add later cannot, and neither
    can one you make when you recover the account with a wallet. The app may then ask
    whether this is your first time. Do not create a key if your first passkey made
    one: sign in with that passkey, or restore the key from its phrase.
  - If you switch to another key and register it, your other devices notice, and ask or
    warn you, if their FairWins is up to date. To use the new key there, restore it from
    its phrase. If you switch without registering it, they do not know (see below).
- A passkey you add from a device that holds the key can use the key in that
  same browser.

## Write down your encryption key

1. On the device that opens your Bitcoin wallet, go to *Recovery → Encryption
   key phrase → Show my phrase* and confirm with your passkey.
2. Write the 28 words on paper, in order. FairWins does not keep a copy and
   cannot show them to you on a device that does not hold the key.

To use them, sign in to the **same account** on the new device, go to
*Recovery → Encryption key phrase → Restore from a phrase*, and type
the words. Before saving anything, FairWins compares the key with the one
registered for your account and with your current backup, and tells you what
matched, what did not, and what it could not check. You then decide, and
confirm with your passkey. It cannot check your Bitcoin wallet, so compare its
addresses with ones you know.

If something did not match, your account has also used another encryption key.
The one you typed can still open an older Bitcoin wallet, but not what the other
key locked.

- Anyone with the words can take your Bitcoin. FairWins never asks for them.
- They are not a wallet seed phrase. Other wallets cannot open them, and a word
  list from another wallet does not work here.
- They do not restore the account or a lost passkey. That is what a second
  passkey or a linked wallet is for.
- If the new device already uses a different encryption key, that key stays in
  use and the restored one is saved beside it. You can switch between them (next
  section).
- Before you remove a passkey, read the warning. Two passkeys in one browser can
  hold different encryption keys, and removing one can lose the only copy. The
  warning can also appear for a key saved by an older version of FairWins, until
  its passkey has opened it here once.
- Some passkeys cannot hold an encryption key. The app says so.

## Switch between saved encryption keys

If one passkey has more than one encryption key in this browser, *Recovery →
Encryption key phrase* lists them under **Keys saved in this browser**. Each has
a short name, such as *Key 3f2a 91bc*.

1. Write down the key in use first (*Show my phrase*).
2. Choose **Switch** beside the other key and confirm with your passkey.
   FairWins compares both keys with your registered key and your backup, and
   shows the results side by side. Nothing has changed yet.
3. Choose **Register on Polygon and switch**, or cancel. This registers the key for
   your account, so your other devices can see that you changed it. It is one
   transaction, and you confirm it with your passkey. The app says first who pays the
   network fee: FairWins, or your account. If the key is already registered, the button
   says **Switch to this key** and nothing is sent.

This browser switches after the network has confirmed the registration.

- **If it does not go through**, this browser keeps the key it has. Try again, or choose
  **Switch this browser only**.
- **If the app does not know yet whether it went through**, do not send another one. Choose
  **Check again**. You can close the page: the Encryption key phrase card keeps showing it.
  After 10 minutes you can send another one, or choose **Stop showing the registration we
  sent**. If FairWins paid the fee, the app can tell you that the old one is no longer expected. If
  your account paid, it has no expiry: it can still go through later, even after a newer
  one. The key it was for is then the registered one again, and the app tells you.
- **If the key cannot be registered** (for example, your account cannot pay the fee),
  the app says so before you switch, and offers **Switch this browser only**. Your other
  devices may then still open the earlier key and its Bitcoin wallet, without a warning.
  You can register the key later from the same card.

**Registering is public.** Anyone can see the public part of your key and that your
account registered it. It does not show your Bitcoin addresses or your data. The
transaction also records the date and the version of our Terms that apply, as your
acknowledgment of them.

After a switch:

- **Bitcoin:** your wallet closes. Unlock it again to open the other key's wallet.
  Until then your portfolio says that Bitcoin is not shown. Bitcoin in the first
  wallet stays there. Switch back to use it.
- **Private terms and saved codes:** new ones you lock use the key now in use.
  Older ones still open while both keys are saved in this browser.
- **Backup:** new backups use the key now in use. It cannot replace a backup it
  does not open. If you restore a backup locked with the other key, FairWins
  tells you first and asks whether to go on.
- **Other members** lock new private terms with the key you registered. A device that
  does not have that key cannot open those. Terms locked with the earlier key still
  open where that key is saved.
- **Your other devices** do not switch by themselves. One that already uses the earlier
  key goes on using it and warns you. One where you sign in for the first time stops and
  asks. To use the new key there, restore it from its phrase. **Update FairWins on your
  other devices first**: an older version that already uses the earlier key goes on using
  it without a warning.
- **Switching back** registers the earlier key again. If you switch on two devices, the
  key registered last is the one that counts, and the other device tells you, if its
  FairWins is up to date.
- **Other open FairWins tabs** in this browser close their Bitcoin wallet and ask
  for your passkey again.

If a Bitcoin send from this browser has not confirmed, or FairWins cannot check
it, FairWins warns you first. The send can still go through. You will not see it
while the other key is in use, so do not send it again. You can wait, or choose
**Switch anyway**. FairWins only knows about sends made in this browser.

A switch changes the key in use only in this browser, for the passkey you are signed in with. If
your passkey can no longer open a saved key, FairWins keeps it but cannot switch
to it. Restore that key from its phrase instead.
