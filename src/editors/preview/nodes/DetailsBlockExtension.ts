import { Node, mergeAttributes } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { getNodeUiContext, subscribeNodeUiContext } from '../nodeUiContext';

/**
 * Safely renders inline Markdown formatting (`code`, **bold**, *italic*) into
 * native DOM nodes without using innerHTML.
 */
function renderInlineSummaryDom(container: HTMLElement, rawText: string): void {
  container.textContent = '';
  const text = rawText || '';
  if (!text) return;

  const tokenRe = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*|~~([^~]+)~~/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      container.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
    }
    if (match[1] !== undefined) {
      const code = document.createElement('code');
      code.textContent = match[1];
      container.appendChild(code);
    } else if (match[2] !== undefined) {
      const strong = document.createElement('strong');
      strong.textContent = match[2];
      container.appendChild(strong);
    } else if (match[3] !== undefined) {
      const em = document.createElement('em');
      em.textContent = match[3];
      container.appendChild(em);
    } else if (match[4] !== undefined) {
      const del = document.createElement('del');
      del.textContent = match[4];
      container.appendChild(del);
    }
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < text.length) {
    container.appendChild(document.createTextNode(text.slice(lastIdx)));
  }
}

export const DetailsBlockExtension = Node.create({
  name: 'detailsBlock',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      summary: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-summary') ?? '',
        renderHTML: (attributes) => ({ 'data-summary': String(attributes.summary ?? '') }),
      },
      open: {
        default: false,
        parseHTML: (element) => element.getAttribute('data-open') === 'true' || element.hasAttribute('open'),
        renderHTML: (attributes) => ({ 'data-open': attributes.open ? 'true' : 'false' }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="details-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'details-block' }), 0];
  },

  renderText({ node }) {
    const summary = String(node.attrs.summary ?? '').trim();
    const bodyText = node.textContent;
    return summary ? `${summary}\n${bodyText}` : bodyText;
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      let currentNode: PMNode = node;
      let isOpen = Boolean(node.attrs.open);
      let isEditingSummary = false;

      const dom = document.createElement('div');
      dom.className = 'pm-details';
      dom.dataset.type = 'details-block';
      dom.dataset.open = isOpen ? 'true' : 'false';

      const header = document.createElement('div');
      header.className = 'pm-details-summary';
      header.contentEditable = 'false';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'pm-details-toggle';

      const arrowSpan = document.createElement('span');
      arrowSpan.className = 'pm-details-arrow';
      arrowSpan.setAttribute('aria-hidden', 'true');

      const titleSpan = document.createElement('span');
      titleSpan.className = 'pm-details-title';

      toggleBtn.append(arrowSpan, titleSpan);

      const summaryInput = document.createElement('input');
      summaryInput.type = 'text';
      summaryInput.className = 'pm-details-input';
      summaryInput.style.display = 'none';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'pm-mini-btn pm-details-edit-btn';

      header.append(toggleBtn, summaryInput, editBtn);

      const contentDOM = document.createElement('div');
      contentDOM.className = 'pm-details-body';

      dom.append(header, contentDOM);

      const syncUi = (pmNode: PMNode) => {
        const { t } = getNodeUiContext();
        const rawSummary = String(pmNode.attrs.summary ?? '').trim();
        dom.dataset.open = isOpen ? 'true' : 'false';
        arrowSpan.textContent = isOpen ? '▾' : '▸';
        toggleBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        renderInlineSummaryDom(titleSpan, rawSummary || t.blocks.detailsDefaultSummary);
        editBtn.textContent = isEditingSummary ? t.blocks.apply : t.blocks.editSummary;
        summaryInput.placeholder = t.blocks.detailsDefaultSummary;
        toggleBtn.style.display = isEditingSummary ? 'none' : '';
        summaryInput.style.display = isEditingSummary ? '' : 'none';
      };

      const commitSummary = () => {
        if (!isEditingSummary) return;
        const nextSummary = summaryInput.value.trim();
        isEditingSummary = false;
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (typeof pos === 'number' && !editor.isDestroyed && nextSummary !== String(currentNode.attrs.summary ?? '')) {
          editor.view.dispatch(
            editor.state.tr.setNodeMarkup(pos, undefined, {
              ...currentNode.attrs,
              summary: nextSummary,
            }),
          );
        } else {
          syncUi(currentNode);
        }
      };

      const startEditSummary = () => {
        isEditingSummary = true;
        summaryInput.value = String(currentNode.attrs.summary ?? '');
        syncUi(currentNode);
        window.setTimeout(() => {
          summaryInput.focus();
          summaryInput.select();
        }, 0);
      };

      toggleBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        isOpen = !isOpen;
        syncUi(currentNode);
      });

      editBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (isEditingSummary) {
          commitSummary();
        } else {
          startEditSummary();
        }
      });

      summaryInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          commitSummary();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          isEditingSummary = false;
          syncUi(currentNode);
          if (!editor.isDestroyed) editor.commands.focus();
        }
      });

      summaryInput.addEventListener('blur', () => {
        if (isEditingSummary) {
          commitSummary();
        }
      });

      const unsubscribe = subscribeNodeUiContext(() => syncUi(currentNode));
      syncUi(node);

      return {
        dom,
        contentDOM,
        update(updatedNode) {
          if (updatedNode.type.name !== 'detailsBlock') return false;
          const openAttrChanged = Boolean(updatedNode.attrs.open) !== Boolean(currentNode.attrs.open);
          currentNode = updatedNode;
          if (openAttrChanged) {
            isOpen = Boolean(updatedNode.attrs.open);
          }
          if (!isEditingSummary) {
            syncUi(updatedNode);
          }
          return true;
        },
        stopEvent(event) {
          const target = event.target as HTMLElement | null;
          return Boolean(target?.closest('.pm-details-summary'));
        },
        ignoreMutation(mutation) {
          if (mutation.type === 'attributes' && (mutation.target === dom || mutation.target === contentDOM)) {
            return true;
          }
          return !contentDOM.contains(mutation.target as globalThis.Node);
        },
        destroy() {
          unsubscribe();
        },
      };
    };
  },
});
