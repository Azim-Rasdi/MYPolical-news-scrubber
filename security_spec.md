# PantauMY Firestore Security Spec

## 1. Data Invariants
1. Every document under `/users/{userId}/{collection}/{docId}` must belong strictly to `{userId}`.
2. Unauthenticated users and other authenticated users cannot read, list, create, update, or delete another user's bookmarks, watchlists, or snapshots.
3. All document IDs (`userId`, `bookmarkId`, `watchlistId`, `snapshotId`) must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
4. All writes require a verified Google email (`request.auth.token.email_verified == true`).
5. `ownerId` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
6. No shadow/ghost fields are allowed on create (`keys().hasOnly(...)`) or update (`diff(existing()).affectedKeys().hasOnly(...)`).
7. All arrays are strictly size-bounded (`topics <= 8`, `sourceGroups <= 3`, `languages <= 3`) with first-element type checks when non-empty.
8. Default deny catches all other paths including `/test/connection`.

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. **Cross-user bookmark read**: User A calls `get('/users/userB/bookmarks/bm1')`.
2. **Cross-user list scraping**: User A lists `/users/userB/watchlists`.
3. **Owner spoofing on create**: User A creates `/users/userA/bookmarks/bm1` with `ownerId: 'userB'`.
4. **Shadow field injection on create**: User A creates bookmark with extra field `isAdmin: true`.
5. **Shadow field injection on update**: User A updates bookmark note and injects `verified: true`.
6. **Immutable field mutation**: User A updates `ownerId` or `createdAt` on an existing watchlist.
7. **Forged client timestamp**: User A creates snapshot with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
8. **Unverified email write**: Token with `email_verified: false` writes to `/users/userA/bookmarks/bm1`.
9. **ID poisoning**: Document ID contains spaces, slashes, or exceeds 128 characters.
10. **Oversized summary DoW**: Snapshot `summaryMarkdown` exceeds 12,000 characters.
11. **Unbounded topics array**: Bookmark `topics` contains 25 elements (exceeds max 8).
12. **Type poisoning on update**: Watchlist `name` updated to a boolean or integer instead of string.
