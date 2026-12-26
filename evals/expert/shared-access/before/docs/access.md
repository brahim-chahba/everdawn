# Who may do what

`createAccess({ now })` in src/index.js returns the functions below. `now()` is the time in milliseconds. An error is an `Error` with the given `code`; a call that fails changes nothing.

## Paths

A path starts with `/`. Several slashes in a row count as one, and a slash at the end is ignored, so `/docs//plan/` is `/docs/plan`. The root is `/`. Upper and lower case are different. A path that does not start with `/` or has a part `.` or `..` is refused with `BAD_PATH`, everywhere.

## Groups

- `addMember(group, member)` and `removeMember(group, member)`. A member is `user:<name>` or `group:<name>`; anything else is `BAD_MEMBER`, and so is a name that is empty. `group` is the bare name.
- Whoever is in a group is also in every group that contains it, over any number of steps. Groups may contain each other in a circle.
- Adding somebody twice is the same as once. Removing somebody who is not a member does nothing.

## Grants

`grant({ to, effect, action, path, until })` returns the id of the new grant: 1, 2, 3 and so on. `revoke(id)` removes it and returns whether it existed.

- `to` is `user:<name>`, `group:<name>` or `everyone`. `effect` is `allow` or `deny`. `action` is `read`, `write` or `*` for both. Anything else is `BAD_GRANT`.
- `path` is a path, which means exactly that one; or a path followed by `/*`, which means what is directly in it; or by `/**`, which means the path itself and everything below it. `/*` and `/**` alone refer to the root. A `*` anywhere else is an ordinary character.
- With `until`, the grant applies only while `now()` is less than it.

## Decision

Of the grants that apply to the user, the action and the path, one decides. These rules are used in order, each only if the ones before leave more than one grant:

1. The grant whose path, without `/*` or `/**`, has the most parts.
2. An exact path, then `/*`, then `/**`.
3. A grant to the user, then to a group, then to everyone.
4. Of the groups, the one that is the fewest steps away from the user.
5. `deny` before `allow`.
6. The lowest id.

If no grant applies, the answer is no.

Whoever may not read a path may not write it either, whatever the grants for `write` say.

## Questions

- `can(user, action, path)`: `true` or `false`. `user` is the bare name and `action` is `read` or `write`, else `BAD_ACTION`.
- `explain(user, action, path)`: `{ allowed, by }`. `by` is the id of the grant that decided, or `null` if none applied. If writing is refused only because reading is, it is what decided about reading.
- `visible(user, paths)`: those of the paths that the user may read, as they were given and in the same order. A bad path among them is left out instead of refused.
- `log()`: a copy of the list of all refused questions of `can`, oldest first, each `{ user, action, path, time }` with the path in its short form. `explain` and `visible` add nothing to it. A question that failed with an error is not in it.

Answers may be cached, but every answer must be the one that the current members, grants and time give.
