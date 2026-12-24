// How VS Code's Markdown preview updates its page after an edit, for the visual
// check of suiren (DD-055, DD-094). Needs `window.morphdom` (morphdom.js).
// Source: https://github.com/microsoft/vscode/tree/1c91914aed890a383db08033967cda600038c34a/extensions/markdown-language-features
// - src/util/previewNodeEquality.ts, whole
// - src/util/sourceLineMap.ts: updateSourceLineAttributes
// - preview-src/index.ts: the case "updateContent" of its message listener, made
//   a function; left out are the marks of a comparison, scripts in the content,
//   the text direction, the menus of images, and the copy buttons of code
// Transpiled from TypeScript to JavaScript without other changes. MIT License,
// Copyright (c) Microsoft Corporation (see the notice below and
// LICENSE-vscode.txt next to this file).
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
const elementNodeType = 1;
const skippedAttributes = new Set([
    'open', // for details
]);
function isElement(node) {
    return node.nodeType === elementNodeType;
}
/**
 * Compares two preview elements for morphdom to see if they are equal.
 *
 * Child nodes, including text, are compared in order. This skips some attributes that should not cause equality
 * to fail and ignores `data-line` values, which are synchronized separately.
 */
function areNodesEqual(a, b) {
    if (a.isEqualNode(b)) {
        return true;
    }
    if (a.tagName !== b.tagName) {
        return false;
    }
    const aAttrs = Array.from(a.attributes).filter(attr => !skippedAttributes.has(attr.name));
    const bAttrs = Array.from(b.attributes).filter(attr => !skippedAttributes.has(attr.name));
    if (aAttrs.length !== bAttrs.length) {
        return false;
    }
    for (let i = 0; i < aAttrs.length; ++i) {
        const aAttr = aAttrs[i];
        const bAttr = bAttrs[i];
        if (aAttr.name !== bAttr.name) {
            return false;
        }
        if (aAttr.value !== bAttr.value && aAttr.name !== 'data-line') {
            return false;
        }
    }
    const aChildren = a.childNodes;
    const bChildren = b.childNodes;
    if (aChildren.length !== bChildren.length) {
        return false;
    }
    for (let i = 0; i < aChildren.length; ++i) {
        const aChild = aChildren[i];
        const bChild = bChildren[i];
        if (aChild.nodeType !== bChild.nodeType) {
            return false;
        }
        if (isElement(aChild) && isElement(bChild)) {
            if (!areNodesEqual(aChild, bChild)) {
                return false;
            }
        }
        else if (aChild.nodeValue !== bChild.nodeValue) {
            return false;
        }
    }
    return true;
}

function updateSourceLineAttributes(from, to) {
    const update = (from, to) => {
        const line = to.getAttribute('data-line');
        if (line !== null && from.getAttribute('data-line') !== line) {
            from.setAttribute('data-line', line);
        }
    };
    update(from, to);
    const fromLines = from.querySelectorAll('[data-line]');
    const toLines = to.querySelectorAll('[data-line]');
    if (fromLines.length !== toLines.length) {
        console.log('unexpected line number change');
    }
    for (let i = 0; i < fromLines.length; ++i) {
        if (toLines[i]) {
            update(fromLines[i], toLines[i]);
        }
    }
}
/**
 * Updates the page.
 *
 * @param {string} content - The HTML of the new page, with its `.markdown-body`
 * @param {boolean} [sameDocument] - Whether it is the document the page shows (`data.source === documentResource`)
 */
export function updateContent(content, sameDocument = true) {
    const root = document.querySelector('.markdown-body');
    const parser = new DOMParser();
    const newContent = parser.parseFromString(content, 'text/html');
    // Strip out meta http-equiv tags
    for (const metaElement of Array.from(newContent.querySelectorAll('meta'))) {
        if (metaElement.hasAttribute('http-equiv')) {
            metaElement.remove();
        }
    }
    if (!sameDocument) {
        const newBody = newContent.querySelector('.markdown-body');
        root.replaceWith(newBody);
    }
    else {
        const newRoot = newContent.querySelector('.markdown-body');
        // Move styles to head
        // This prevents an ugly flash of unstyled content
        const styles = newRoot.querySelectorAll('link');
        for (const style of styles) {
            style.remove();
        }
        newRoot.prepend(...styles);
        window.morphdom(root, newRoot, {
            childrenOnly: true,
            onBeforeElUpdated: (fromEl, toEl) => {
                if (areNodesEqual(fromEl, toEl)) {
                    // areEqual doesn't look at `data-line` so copy those over manually
                    updateSourceLineAttributes(fromEl, toEl);
                    return false;
                }
                if (fromEl.tagName === 'DETAILS' && toEl.tagName === 'DETAILS') {
                    if (fromEl.hasAttribute('open')) {
                        toEl.setAttribute('open', '');
                    }
                }
                return true;
            },
            addChild: (parentNode, childNode) => {
                parentNode.appendChild(childNode);
            }
        });
    }
    window.dispatchEvent(new CustomEvent('vscode.markdown.updateContent'));
}
