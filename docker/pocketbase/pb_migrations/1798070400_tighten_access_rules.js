/**
 * Tightens the access rules of a database created by an earlier version.
 *
 * PocketBase runs this once, on the first start after the upgrade and before it
 * accepts requests. It only changes rules: no record or field is touched.
 * A new, empty database has no collections yet and is left alone; the app
 * creates them from pb_schema.json, which carries the same rules.
 *
 * There is no down migration, because the earlier rules must not come back.
 */
migrate((app) => {
  const rules = {
    "users": {
      "listRule": "id = @request.auth.id",
      "viewRule": "id = @request.auth.id",
      "createRule": "",
      "updateRule": "id = @request.auth.id",
      "deleteRule": "id = @request.auth.id"
    },
    "workspaces": {
      "listRule": "owner = @request.auth.id",
      "viewRule": "owner = @request.auth.id",
      "createRule": "@request.auth.id != '' && owner = @request.auth.id",
      "updateRule": "owner = @request.auth.id && (@request.body.owner:isset = false || @request.body.owner = owner)",
      "deleteRule": "owner = @request.auth.id"
    },
    "blueprints": {
      "listRule": "visibility = 'public' || owner = @request.auth.id || (visibility = 'shared' && @collection.collaborators.blueprint ?= id && @collection.collaborators.user ?= @request.auth.id && @collection.collaborators.acceptedAt ?!= '')",
      "viewRule": "visibility = 'public' || owner = @request.auth.id || (visibility = 'shared' && @collection.collaborators.blueprint ?= id && @collection.collaborators.user ?= @request.auth.id && @collection.collaborators.acceptedAt ?!= '')",
      "createRule": "@request.auth.id != '' && owner = @request.auth.id && workspace.owner = @request.auth.id",
      "updateRule": "@request.auth.id != '' && (@request.body.owner:isset = false || @request.body.owner = owner) && ((owner = @request.auth.id && (@request.body.workspace:isset = false || @request.body.workspace.owner = @request.auth.id)) || (visibility != 'private' && (@request.body.workspace:isset = false || @request.body.workspace = workspace) && (@request.body.visibility:isset = false || @request.body.visibility = visibility) && @collection.collaborators.blueprint ?= id && @collection.collaborators.user ?= @request.auth.id && @collection.collaborators.acceptedAt ?!= '' && (@collection.collaborators.permissionLevel ?= 'editor' || @collection.collaborators.permissionLevel ?= 'admin')))",
      "deleteRule": "owner = @request.auth.id"
    },
    "items": {
      "listRule": "blueprint.visibility = 'public' || blueprint.owner = @request.auth.id || (blueprint.visibility = 'shared' && @collection.collaborators.blueprint ?= blueprint && @collection.collaborators.user ?= @request.auth.id && @collection.collaborators.acceptedAt ?!= '')",
      "viewRule": "blueprint.visibility = 'public' || blueprint.owner = @request.auth.id || (blueprint.visibility = 'shared' && @collection.collaborators.blueprint ?= blueprint && @collection.collaborators.user ?= @request.auth.id && @collection.collaborators.acceptedAt ?!= '')",
      "createRule": "@request.auth.id != '' && (parent = '' || parent.blueprint = blueprint) && (blueprint.owner = @request.auth.id || (blueprint.visibility != 'private' && @collection.collaborators.blueprint ?= blueprint && @collection.collaborators.user ?= @request.auth.id && @collection.collaborators.acceptedAt ?!= '' && (@collection.collaborators.permissionLevel ?= 'editor' || @collection.collaborators.permissionLevel ?= 'admin')))",
      "updateRule": "@request.auth.id != '' && (@request.body.blueprint:isset = false || @request.body.blueprint = blueprint) && (@request.body.parent:isset = false || @request.body.parent = '' || @request.body.parent.blueprint = blueprint) && (blueprint.owner = @request.auth.id || (blueprint.visibility != 'private' && @collection.collaborators.blueprint ?= blueprint && @collection.collaborators.user ?= @request.auth.id && @collection.collaborators.acceptedAt ?!= '' && (@collection.collaborators.permissionLevel ?= 'editor' || @collection.collaborators.permissionLevel ?= 'admin')))",
      "deleteRule": "@request.auth.id != '' && (blueprint.owner = @request.auth.id || (blueprint.visibility != 'private' && @collection.collaborators.blueprint ?= blueprint && @collection.collaborators.user ?= @request.auth.id && @collection.collaborators.acceptedAt ?!= '' && (@collection.collaborators.permissionLevel ?= 'editor' || @collection.collaborators.permissionLevel ?= 'admin')))"
    },
    "collaborators": {
      "listRule": "@request.auth.id != '' && (blueprint.owner = @request.auth.id || user = @request.auth.id)",
      "viewRule": "@request.auth.id != '' && (blueprint.owner = @request.auth.id || user = @request.auth.id)",
      "createRule": "@request.auth.id != '' && blueprint.owner = @request.auth.id && user != @request.auth.id && acceptedAt = ''",
      "updateRule": "@request.auth.id != '' && (@request.body.blueprint:isset = false || @request.body.blueprint = blueprint) && (@request.body.user:isset = false || @request.body.user = user) && ((blueprint.owner = @request.auth.id && @request.body.acceptedAt:isset = false) || (user = @request.auth.id && @request.body.permissionLevel:isset = false && @request.body.invitedAt:isset = false))",
      "deleteRule": "@request.auth.id != '' && (blueprint.owner = @request.auth.id || user = @request.auth.id)"
    },
    "instances": {
      "listRule": "user = @request.auth.id",
      "viewRule": "user = @request.auth.id",
      "createRule": "@request.auth.id != '' && user = @request.auth.id && (blueprint.visibility = 'public' || blueprint.owner = @request.auth.id || (blueprint.visibility = 'shared' && @collection.collaborators.blueprint ?= blueprint && @collection.collaborators.user ?= @request.auth.id && @collection.collaborators.acceptedAt ?!= ''))",
      "updateRule": "user = @request.auth.id && (@request.body.user:isset = false || @request.body.user = user) && (@request.body.blueprint:isset = false || @request.body.blueprint = blueprint)",
      "deleteRule": "user = @request.auth.id"
    },
    "instanceItems": {
      "listRule": "instance.user = @request.auth.id",
      "viewRule": "instance.user = @request.auth.id",
      "createRule": "@request.auth.id != '' && instance.user = @request.auth.id && (parent = '' || parent.instance = instance)",
      "updateRule": "instance.user = @request.auth.id && (@request.body.instance:isset = false || @request.body.instance = instance) && (@request.body.parent:isset = false || @request.body.parent = '' || @request.body.parent.instance = instance)",
      "deleteRule": "instance.user = @request.auth.id"
    },
    "notifications": {
      "listRule": "user = @request.auth.id",
      "viewRule": "user = @request.auth.id",
      "createRule": null,
      "updateRule": "user = @request.auth.id && (@request.body.user:isset = false || @request.body.user = user)",
      "deleteRule": "user = @request.auth.id"
    },
    "activityLog": {
      "listRule": "user = @request.auth.id || (@collection.blueprints.id ?= resourceId && @collection.blueprints.visibility ?= 'shared' && @collection.collaborators.blueprint ?= resourceId && @collection.collaborators.user ?= @request.auth.id && @collection.collaborators.acceptedAt ?!= '')",
      "viewRule": "user = @request.auth.id || (@collection.blueprints.id ?= resourceId && @collection.blueprints.visibility ?= 'shared' && @collection.collaborators.blueprint ?= resourceId && @collection.collaborators.user ?= @request.auth.id && @collection.collaborators.acceptedAt ?!= '')",
      "createRule": null,
      "updateRule": null,
      "deleteRule": "user = @request.auth.id"
    }
  };

  const existing = {};
  for (const collection of app.findAllCollections()) {
    existing[collection.name] = collection;
  }
  if (!existing.blueprints) return;

  for (const name of Object.keys(rules)) {
    const collection = existing[name];
    if (!collection) continue;
    for (const rule of Object.keys(rules[name])) {
      collection[rule] = rules[name][rule];
    }
    app.save(collection);
  }
}, () => {});
