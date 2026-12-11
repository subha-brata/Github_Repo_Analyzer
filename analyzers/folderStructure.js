const buildTree = (folderStructure) => {
    const tree = {};
    const groups = {};

    for (const item of folderStructure) {
        if (item.type !== "file") continue;

        const parts = item.path.split("/");

        if (parts.length < 2) continue;

        const fileName = parts.pop();
        const parent = parts.join("/");

        if (!groups[parent]) {
            groups[parent] = [];
        }

        const name = fileName.includes(".")
            ? fileName.substring(0, fileName.lastIndexOf("."))
            : fileName;

        groups[parent].push(name);
    }

    for (const [parent, files] of Object.entries(groups)) {
        if (files.length > 1) {
            const folderName = parent.split("/").pop();

            const root = parent
                .split("/")
                .slice(0, -1)
                .join("/");

            const value = `${folderName}(${files.join(",")})`;

            if (!tree[root]) {
                tree[root] = [];
            }

            tree[root].push(value);
        }
    }
    for (const item of folderStructure) {
        if (item.type !== "folder") continue;

        const parts = item.path.split("/");

        if (parts.length < 2) continue;

        const folderName = parts.pop();
        const parent = parts.join("/");

        if (!tree[parent]) {
            tree[parent] = [];
        }

        const alreadyExists = tree[parent].some(
            value =>
                value === folderName ||
                value.startsWith(`${folderName}(`)
        );

        if (!alreadyExists) {
            tree[parent].push(folderName);
        }
    }

    return tree;
}

export {buildTree};
