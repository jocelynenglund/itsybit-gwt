import { NotBuiltYet } from "../../gwt.mjs";
// Slices that are not built yet: the stubs a generated spec runs against.
export function releaseChore() { throw new NotBuiltYet(); }
export function choreReport() { throw new NotBuiltYet(); }
// Not stubs: they fail some other way, which is an ordinary failure.
export function brokenChore() { throw new Error("boom"); }
export function notImplementedChore() { throw new Error("Not implemented: Release Chore"); }
// A NotBuiltYet from a second install of gwt.mjs: not instanceof ours, matched by name.
class NotBuiltYetCopy extends Error { constructor() { super("not built yet"); this.name = "NotBuiltYet"; } }
export function duplicateInstallChore() { throw new NotBuiltYetCopy(); }
// Reached indirectly: wrapped in an AggregateError.
export function aggregateStub() { throw new AggregateError([new NotBuiltYet(), new NotBuiltYet()], "all"); }
export function aggregateMixed() { throw new AggregateError([new NotBuiltYet(), new Error("boom")], "mixed"); }
export function aggregateOther() { throw new AggregateError([new Error("boom")], "other"); }
