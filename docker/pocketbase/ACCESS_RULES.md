# PocketBase Collection Access Rules

PocketBase is reachable from the internet, so these rules are what separates one user's data from another's. The checks in the Next.js app come on top.

The rules live in [pb_schema.json](pb_schema.json). `src/test/access-rules.test.ts` checks them against a real PocketBase.

"Collaborator" below always means someone who has **accepted** the invitation to a template that is not private.

| Collection | List / View | Create | Update | Delete |
| --- | --- | --- | --- | --- |
| `users` | Own account | Anyone (sign-up) | Own account | Own account |
| `workspaces` | Owner | Signed in, as owner | Owner | Owner |
| `blueprints` | Public: anyone. Shared: owner and collaborators. Private: owner | Owner of the workspace, as owner | Owner; editor and admin collaborators, except visibility and workspace | Owner |
| `items` | Same as their blueprint | Owner, editor and admin collaborators | Same as create | Same as create |
| `collaborators` | Blueprint owner and the invited person | Blueprint owner | Owner: permission level. Invited person: accept | Owner and the invited person |
| `instances` | Owner | Signed in, for themselves, from a blueprint they can see | Owner | Owner |
| `instanceItems` | Owner of the instance | Owner of the instance | Owner of the instance | Owner of the instance |
| `notifications` | Recipient | Server only | Recipient | Recipient |
| `activityLog` | Own activity; collaborators for shared blueprints | Server only | Nobody | Own activity |
| `providerSecrets` | Server only | Server only | Server only | Server only |

Records cannot be moved to another owner, blueprint or instance.

## Writing rules

- "Server only" is `null` in the schema: only the superuser gets through.
- An empty string `""` means **everyone**, signed in or not. Never use it to mean "no access".
- To check a collaborator, use `?=` and `?!=` for every condition on `@collection.collaborators`. They must hold for the same record. A plain `=` asks whether **all** collaborator records match.
- `@request.body.field:isset = false || @request.body.field = field` keeps a field from being changed.
- Add a migration for every change, see [README.md](README.md#migrations).

## Permission levels

| Level | Can do |
| --- | --- |
| **viewer** | Read the blueprint and its items |
| **editor** | Also change them |
| **admin** | Also change them. Managing collaborators is up to the owner |
