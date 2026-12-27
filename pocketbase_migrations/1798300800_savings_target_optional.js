/// <reference path="../pb_data/types.d.ts" />
// Moni — épargne sans objectif.
// Pour PocketBase, un nombre "required" refuse 0 : on rend savings_goals.target_amount
// facultatif (0 = épargne libre) et on lève un éventuel minimum. Sans effet si c'est déjà le cas.
migrate((app) => {
  const c = app.findCollectionByNameOrId("savings_goals")
  const f = c.fields.getByName("target_amount")
  if (!f) throw new Error("savings_goals.target_amount introuvable")
  f.required = false
  if (f.min !== null && f.min > 0) f.min = null
  app.save(c)
}, (app) => {
  // Rien à annuler : remettre "required" bloquerait les épargnes sans objectif existantes.
})
