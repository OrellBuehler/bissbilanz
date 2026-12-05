const reason =
	'Module-level code runs once on import. Testing it means reloading every related test file per mutant, so it is ignored like a static mutant.';

const isScope = (path) => path.isFunction() || path.isClass();

const containsScope = (path) => {
	let found = false;
	path.traverse({
		enter(child) {
			if (isScope(child)) {
				found = true;
				child.stop();
			}
		}
	});
	return found;
};

export const strykerPlugins = [
	{
		kind: 'Ignore',
		name: 'module-level',
		value: {
			shouldIgnore(path) {
				if (path.isProgram() || isScope(path) || path.findParent(isScope)) return undefined;
				return containsScope(path) ? undefined : reason;
			}
		}
	}
];
