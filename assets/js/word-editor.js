/* ==========================================================================
   Med Atlas — TipTap Word-Style WYSIWYG Editor
   - Giữ nguyên 100% 4 loại khung màu của thư viện: [!LS], [!ANSWER], [!LECTURER], [!VIGNETTE]
   - Dán ảnh trực tiếp (Ctrl+V / kéo-thả / nút Chèn ảnh) -> nén WebP -> đẩy lên GitHub Repo
   - Xuất ngược Markdown sạch (không Base64) -> lưu & đồng bộ lên GitHub Gist
   ========================================================================== */

import { Editor, Node, mergeAttributes } from 'https://esm.sh/@tiptap/core@2.11.5';
import StarterKit from 'https://esm.sh/@tiptap/starter-kit@2.11.5';
import Image from 'https://esm.sh/@tiptap/extension-image@2.11.5';
import Highlight from 'https://esm.sh/@tiptap/extension-highlight@2.11.5';
import TextStyle from 'https://esm.sh/@tiptap/extension-text-style@2.11.5';
import Color from 'https://esm.sh/@tiptap/extension-color@2.11.5';
import Underline from 'https://esm.sh/@tiptap/extension-underline@2.11.5';
import Table from 'https://esm.sh/@tiptap/extension-table@2.11.5';
import TableRow from 'https://esm.sh/@tiptap/extension-table-row@2.11.5';
import TableHeader from 'https://esm.sh/@tiptap/extension-table-header@2.11.5';
import TableCell from 'https://esm.sh/@tiptap/extension-table-cell@2.11.5';
import { Markdown } from 'https://esm.sh/tiptap-markdown@0.8.10';

import { uploadImageToGitHub } from './github-image-upload.js';
import { protectSpecialBlocks, restoreSpecialBlocks } from './editor-roundtrip.js';

const CALLOUT_META = {
  ls:            { tag: 'LS',            icon: '🩺', label: 'Lâm sàng',    defaultTitle: 'Câu hỏi kích hoạt tư duy' },
  answer:        { tag: 'ANSWER',        icon: '✅', label: 'Chốt đáp án', defaultTitle: 'Chốt đáp án' },
  lecturer:      { tag: 'LECTURER',      icon: '🎓', label: 'Giảng viên',  defaultTitle: 'Ghi chú giảng viên' },
  vignette:      { tag: 'VIGNETTE',      icon: '📋', label: 'Bệnh án',     defaultTitle: 'Bệnh án mẫu nguyên văn' },
  image_pending: { tag: 'IMAGE_PENDING', icon: '🖼', label: 'Bổ sung hình', defaultTitle: 'Hình ảnh cần bổ sung' },
  needs_review:  { tag: 'NEEDS_REVIEW',  icon: '⚠', label: 'Cần đối chiếu', defaultTitle: 'Nội dung cần đối chiếu nguồn' },
};

function escapeAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Chuyển các khối `> [!LS|ANSWER|LECTURER|VIGNETTE] Tiêu đề` trong Markdown cũ
 * thành thẻ HTML `<div class="med-callout-node" ...>` để TipTap hiển thị đúng khung màu.
 */
function preprocessMedCalloutsForTipTap(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const match = lines[i].match(/^>\s*\[!(LECTURER|VIGNETTE|LS|ANSWER|IMAGE_PENDING|NEEDS_REVIEW)\]\s*(.*)$/i);
    if (match) {
      const kind = match[1].toLowerCase();
      const meta = CALLOUT_META[kind] || CALLOUT_META.ls;
      const title = match[2].trim() || meta.defaultTitle;
      const bodyLines = [];
      i++;
      while (i < lines.length && /^>/.test(lines[i])) {
        if (/^>\s*\[!(LECTURER|VIGNETTE|LS|ANSWER|IMAGE_PENDING|NEEDS_REVIEW)\]/i.test(lines[i])) break;
        bodyLines.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      const bodyMd = bodyLines.join('\n').trim() || '';
      out.push(
        `<div class="med-callout-node" data-callout-kind="${kind}" data-callout-title="${escapeAttr(title)}">\n\n${bodyMd}\n\n</div>`
      );
      continue;
    }
    out.push(lines[i]);
    i++;
  }
  return out.join('\n');
}

/**
 * Custom TipTap Image hỗ trợ trạng thái `data-uploading` khi đang nén & đẩy lên GitHub.
 */
const SlideImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      uploading: {
        default: false,
        parseHTML: () => false,
        renderHTML: (attrs) => (attrs.uploading ? { 'data-uploading': 'true' } : {}),
      },
    };
  },
});

/**
 * Custom TipTap Node cho 4 loại khung màu của Med Atlas.
 * Khi lưu sẽ xuất ngược lại đúng cú pháp `> [!LS] Tiêu đề\n> ...` tương thích 100% với app.js.
 */
const MedCalloutNode = Node.create({
  name: 'medCallout',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      kind: {
        default: 'ls',
        parseHTML: (el) => (el.getAttribute('data-callout-kind') || 'ls').toLowerCase(),
        renderHTML: (attrs) => ({ 'data-callout-kind': attrs.kind }),
      },
      title: {
        default: 'Câu hỏi kích hoạt tư duy',
        parseHTML: (el) => el.getAttribute('data-callout-title') || '',
        renderHTML: (attrs) => ({ 'data-callout-title': attrs.title }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div.med-callout-node' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { class: 'med-callout-node' }), 0];
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('div');
      dom.className = 'med-callout-node';
      dom.setAttribute('data-callout-kind', node.attrs.kind);

      const head = document.createElement('div');
      head.className = 'med-callout-head';
      head.contentEditable = 'false';

      const badge = document.createElement('span');
      badge.className = 'med-callout-badge';

      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'med-callout-title-input';
      titleInput.placeholder = 'Nhập tiêu đề khung...';

      const updateHeader = (attrs) => {
        const meta = CALLOUT_META[attrs.kind] || CALLOUT_META.ls;
        dom.setAttribute('data-callout-kind', attrs.kind);
        badge.textContent = `${meta.icon} ${meta.label}`;
        if (document.activeElement !== titleInput) {
          titleInput.value = attrs.title || meta.defaultTitle;
        }
      };

      titleInput.addEventListener('input', () => {
        if (typeof getPos !== 'function') return;
        const pos = getPos();
        if (typeof pos !== 'number') return;
        const currentNode = editor.state.doc.nodeAt(pos);
        if (!currentNode) return;
        const tr = editor.state.tr.setNodeMarkup(pos, undefined, {
          ...currentNode.attrs,
          title: titleInput.value,
        });
        editor.view.dispatch(tr);
      });

      // Ngăn ProseMirror nuốt phím khi đang gõ tiêu đề khung
      titleInput.addEventListener('keydown', (e) => e.stopPropagation());
      titleInput.addEventListener('mousedown', (e) => e.stopPropagation());

      head.appendChild(badge);
      head.appendChild(titleInput);

      const contentDOM = document.createElement('div');
      contentDOM.className = 'med-callout-body';

      dom.appendChild(head);
      dom.appendChild(contentDOM);
      updateHeader(node.attrs);

      return {
        dom,
        contentDOM,
        update(updatedNode) {
          if (updatedNode.type.name !== 'medCallout') return false;
          updateHeader(updatedNode.attrs);
          return true;
        },
        stopEvent(event) {
          return head.contains(event.target);
        },
      };
    };
  },

  addCommands() {
    return {
      setMedCallout:
        (kind = 'ls') =>
        ({ commands, state }) => {
          const meta = CALLOUT_META[kind] || CALLOUT_META.ls;
          const { $from } = state.selection;
          // Nếu con trỏ đang nằm trong khung -> đổi loại/màu khung luôn
          for (let d = $from.depth; d > 0; d--) {
            const ancestor = $from.node(d);
            if (ancestor.type.name === this.name) {
              const prevMeta = CALLOUT_META[ancestor.attrs.kind];
              const shouldReplaceDefaultTitle =
                !ancestor.attrs.title || ancestor.attrs.title === prevMeta?.defaultTitle;
              return commands.updateAttributes(this.name, {
                kind,
                ...(shouldReplaceDefaultTitle ? { title: meta.defaultTitle } : {}),
              });
            }
          }
          // Nếu chưa ở trong khung -> bọc đoạn hiện tại thành khung mới
          return commands.wrapIn(this.name, { kind, title: meta.defaultTitle });
        },
      unsetMedCallout:
        () =>
        ({ commands }) =>
          commands.lift(this.name),
    };
  },

  addStorage() {
    return {
      markdown: {
        serialize(state, node) {
          const kind = (node.attrs.kind || 'ls').toUpperCase();
          const meta = CALLOUT_META[node.attrs.kind] || CALLOUT_META.ls;
          const title = (node.attrs.title || meta.defaultTitle).trim();
          state.write(`> [!${kind}] ${title}\n`);
          state.wrapBlock('> ', null, node, () => {
            state.renderContent(node);
          });
          state.closeBlock(node);
        },
        parse: {},
      },
    };
  },
});

/* ==========================================================================
   Controller singleton gắn vào window.MedAtlasWordEditor
   ========================================================================== */
class WordEditorController {
  constructor() {
    this.editor = null;
    this.container = null;
    this.options = null;
    this.isRawMode = false;
    this.uploadingCount = 0;
    this.rawTextarea = null;
    this.paperEl = null;
    this.statusEl = null;
    this.toolbarEl = null;
  }

  isOpen() {
    return Boolean(this.editor);
  }

  _setStatus(text, type = '') {
    if (!this.statusEl) return;
    this.statusEl.textContent = text;
    this.statusEl.className = 'word-status-pill' + (type ? ` is-${type}` : '');
  }

  open(options) {
    this.close();
    this.options = options;
    this.container = options.container;
    this.isRawMode = false;
    this.uploadingCount = 0;

    this.container.innerHTML = `
      <div class="word-editor-shell">
        <div class="word-ribbon-wrap">
          <div class="word-ribbon-row">
            <div class="word-ribbon-group">
              <button type="button" class="wr-btn" data-act="h1" title="Tiêu đề lớn (H1)">H1</button>
              <button type="button" class="wr-btn" data-act="h2" title="Mục lớn (H2)">H2</button>
              <button type="button" class="wr-btn" data-act="h3" title="Mục nhỏ (H3)">H3</button>
              <button type="button" class="wr-btn" data-act="bold" title="In đậm (Ctrl+B)"><b>B</b></button>
              <button type="button" class="wr-btn" data-act="italic" title="In nghiêng (Ctrl+I)"><i>I</i></button>
              <button type="button" class="wr-btn" data-act="underline" title="Gạch chân (Ctrl+U)"><u>U</u></button>
              <button type="button" class="wr-btn" data-act="code" title="Mã / phác đồ">&lt;/&gt;</button>
            </div>

            <div class="word-ribbon-group">
              <button type="button" class="wr-btn wr-swatch wr-swatch--yellow" data-hl="#FEF08A" title="Bút dạ quang vàng">A</button>
              <button type="button" class="wr-btn wr-swatch wr-swatch--green" data-hl="#BBF7D0" title="Bút dạ quang xanh lá">A</button>
              <button type="button" class="wr-btn wr-swatch wr-swatch--pink" data-hl="#FECDD3" title="Bút dạ quang hồng">A</button>
              <button type="button" class="wr-btn wr-swatch wr-swatch--blue" data-hl="#DBEAFE" title="Bút dạ quang xanh dương">A</button>
              <button type="button" class="wr-btn" data-act="clear-hl" title="Xóa highlight">⌫</button>
            </div>

            <div class="word-ribbon-group">
              <button type="button" class="wr-btn" data-act="bullet" title="Danh sách chấm">• List</button>
              <button type="button" class="wr-btn" data-act="ordered" title="Danh sách số">1. List</button>
              <button type="button" class="wr-btn" data-act="table" title="Chèn bảng 3x3">⊞ Bảng</button>
              <button type="button" class="wr-btn" data-act="hr" title="Đường kẻ ngang">―</button>
            </div>

            <div class="word-ribbon-spacer"></div>

            <div class="word-ribbon-group">
              <label class="wr-btn wr-btn--upload" title="Chọn ảnh hoặc bấm Ctrl+V trực tiếp vào bài">
                + Chèn ảnh slide
                <input type="file" accept="image/*" class="wr-image-input" hidden />
              </label>
              <button type="button" class="wr-btn" data-act="toggle-raw" title="Xem / sửa mã Markdown thô">MD</button>
              <button type="button" class="wr-btn" data-act="download" title="Tải file .md về máy">Tải .md</button>
              <button type="button" class="wr-btn wr-btn--primary" data-act="save">Lưu &amp; Đồng bộ</button>
              <button type="button" class="wr-btn" data-act="cancel">Hủy</button>
            </div>
          </div>

          <div class="word-ribbon-row">
            <div class="word-ribbon-group">
              <button type="button" class="wr-btn wr-callout-ls" data-callout="ls" title="Khung Lâm sàng / Câu hỏi kích hoạt">🩺 Lâm sàng</button>
              <button type="button" class="wr-btn wr-callout-answer" data-callout="answer" title="Khung Chốt đáp án">✅ Chốt đáp án</button>
              <button type="button" class="wr-btn wr-callout-lecturer" data-callout="lecturer" title="Khung Ghi chú giảng viên">🎓 Giảng viên</button>
              <button type="button" class="wr-btn wr-callout-vignette" data-callout="vignette" title="Khung Bệnh án mẫu (tự gập khi đọc)">📋 Bệnh án</button>
              <button type="button" class="wr-btn" data-act="unset-callout" title="Gỡ khung màu hiện tại">✕ Gỡ khung</button>
            </div>

            <div class="word-ribbon-group wr-table-tools" hidden>
              <button type="button" class="wr-btn" data-act="add-row" title="Thêm dòng">+ Dòng</button>
              <button type="button" class="wr-btn" data-act="add-col" title="Thêm cột">+ Cột</button>
              <button type="button" class="wr-btn" data-act="del-table" title="Xóa bảng">✕ Bảng</button>
            </div>
          </div>

          <div class="word-editor-status">
            <span class="word-status-pill" data-role="status">Mẹo: Chụp slide (Win+Shift+S) rồi bấm Ctrl+V thẳng vào bài — ảnh tự nén WebP &amp; lưu lên GitHub.</span>
          </div>
        </div>

        <div class="word-paper-surface" data-role="paper"></div>
        <textarea class="word-raw-md" data-role="raw" spellcheck="false" hidden></textarea>
      </div>
    `;

    this.toolbarEl = this.container.querySelector('.word-ribbon-wrap');
    this.paperEl = this.container.querySelector('[data-role="paper"]');
    this.rawTextarea = this.container.querySelector('[data-role="raw"]');
    this.statusEl = this.container.querySelector('[data-role="status"]');
    const tableToolsEl = this.container.querySelector('.wr-table-tools');
    const fileInput = this.container.querySelector('.wr-image-input');

    this.protectedState = protectSpecialBlocks(options.markdown || '');
    const preparedMd = preprocessMedCalloutsForTipTap(this.protectedState.bodyForEditor);

    this.editor = new Editor({
      element: this.paperEl,
      content: preparedMd,
      extensions: [
        StarterKit,
        Underline,
        TextStyle,
        Color,
        Highlight.configure({ multicolor: true }),
        SlideImage.configure({ allowBase64: false }),
        Table.configure({ resizable: true }),
        TableRow,
        TableHeader,
        TableCell,
        MedCalloutNode,
        Markdown.configure({
          html: true,
          tightLists: true,
          bulletListMarker: '-',
          transformPastedText: true,
        }),
      ],
      editorProps: {
        handlePaste: (view, event) => {
          const items = Array.from(event.clipboardData?.items || []);
          const imgItem = items.find((i) => i.type.startsWith('image/'));
          if (imgItem) {
            event.preventDefault();
            const file = imgItem.getAsFile();
            if (file) this._handleImageUpload(file, view);
            return true;
          }
          return false;
        },
        handleDrop: (view, event) => {
          const file = Array.from(event.dataTransfer?.files || []).find((f) =>
            f.type.startsWith('image/')
          );
          if (file) {
            event.preventDefault();
            this._handleImageUpload(file, view);
            return true;
          }
          return false;
        },
      },
      onSelectionUpdate: ({ editor }) => {
        this._syncToolbarActiveState(editor, tableToolsEl);
      },
      onTransaction: ({ editor }) => {
        this._syncToolbarActiveState(editor, tableToolsEl);
      },
    });

    this.toolbarEl.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      const act = btn.dataset.act;
      const hl = btn.dataset.hl;
      const callout = btn.dataset.callout;

      if (act === 'save') {
        if (this.uploadingCount > 0) {
          this._setStatus('Vui lòng đợi ảnh tải lên GitHub xong trước khi lưu...', 'uploading');
          return;
        }
        const md = this.getMarkdown();
        this.options?.onSave?.(md);
        return;
      }
      if (act === 'cancel') {
        this.options?.onCancel?.();
        return;
      }
      if (act === 'download') {
        this.options?.onDownload?.(this.getMarkdown());
        return;
      }
      if (act === 'toggle-raw') {
        this._toggleRawMode(btn);
        return;
      }

      if (this.isRawMode) return;
      const chain = this.editor.chain().focus();

      if (act === 'h1') chain.toggleHeading({ level: 1 }).run();
      else if (act === 'h2') chain.toggleHeading({ level: 2 }).run();
      else if (act === 'h3') chain.toggleHeading({ level: 3 }).run();
      else if (act === 'bold') chain.toggleBold().run();
      else if (act === 'italic') chain.toggleItalic().run();
      else if (act === 'underline') chain.toggleUnderline().run();
      else if (act === 'code') chain.toggleCode().run();
      else if (act === 'bullet') chain.toggleBulletList().run();
      else if (act === 'ordered') chain.toggleOrderedList().run();
      else if (act === 'hr') chain.setHorizontalRule().run();
      else if (act === 'table') chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
      else if (act === 'add-row') chain.addRowAfter().run();
      else if (act === 'add-col') chain.addColumnAfter().run();
      else if (act === 'del-table') chain.deleteTable().run();
      else if (act === 'clear-hl') chain.unsetHighlight().run();
      else if (act === 'unset-callout') chain.unsetMedCallout().run();
      else if (hl) chain.toggleHighlight({ color: hl }).run();
      else if (callout) chain.setMedCallout(callout).run();
    });

    fileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) this._handleImageUpload(file, this.editor.view);
      e.target.value = '';
    });

    this.editor.commands.focus('start');
  }

  _syncToolbarActiveState(editor, tableToolsEl) {
    if (!this.toolbarEl) return;
    const map = {
      h1: editor.isActive('heading', { level: 1 }),
      h2: editor.isActive('heading', { level: 2 }),
      h3: editor.isActive('heading', { level: 3 }),
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      underline: editor.isActive('underline'),
      code: editor.isActive('code'),
      bullet: editor.isActive('bulletList'),
      ordered: editor.isActive('orderedList'),
    };
    Object.entries(map).forEach(([act, active]) => {
      const b = this.toolbarEl.querySelector(`button[data-act="${act}"]`);
      if (b) b.classList.toggle('is-active', active);
    });
    if (tableToolsEl) {
      tableToolsEl.hidden = !editor.isActive('table');
    }
  }

  _toggleRawMode(btn) {
    if (!this.editor) return;
    if (!this.isRawMode) {
      this.rawTextarea.value = this.getMarkdown();
      this.paperEl.hidden = true;
      this.rawTextarea.hidden = false;
      this.isRawMode = true;
      btn.classList.add('is-active');
      this._setStatus('Đang xem mã Markdown thô (bảo toàn 100% YAML frontmatter & dropdown).');
    } else {
      this.protectedState = protectSpecialBlocks(this.rawTextarea.value);
      const prepared = preprocessMedCalloutsForTipTap(this.protectedState.bodyForEditor);
      this.editor.commands.setContent(prepared);
      this.rawTextarea.hidden = true;
      this.paperEl.hidden = false;
      this.isRawMode = false;
      btn.classList.remove('is-active');
      this._setStatus('Đã quay về giao diện soạn thảo Word.');
    }
  }

  async _handleImageUpload(file, view) {
    if (!file || !file.type.startsWith('image/')) return;
    const tempUrl = URL.createObjectURL(file);
    const cleanAlt = (file.name || 'Slide').replace(/\.[^.]+$/, '');

    // Hiện ảnh preview ngay tại vị trí con trỏ
    const { schema } = view.state;
    const imgNode = schema.nodes.image.create({
      src: tempUrl,
      alt: cleanAlt,
      uploading: true,
    });
    view.dispatch(view.state.tr.replaceSelectionWith(imgNode));

    this.uploadingCount++;
    this._setStatus('Đang nén ảnh sang WebP và tải lên GitHub Repo...', 'uploading');

    try {
      const uploaded = await uploadImageToGitHub(file, {
        subjectId: this.options?.subject?.id,
        lessonId: this.options?.lesson?.id,
      });

      // Thay URL tạm bằng URL GitHub sạch
      if (this.editor && !this.editor.isDestroyed) {
        const { doc } = this.editor.view.state;
        let replaced = false;
        doc.descendants((n, pos) => {
          if (!replaced && n.type.name === 'image' && n.attrs.src === tempUrl) {
            const tr = this.editor.view.state.tr.setNodeMarkup(pos, undefined, {
              ...n.attrs,
              src: uploaded.url,
              alt: cleanAlt,
              uploading: false,
            });
            this.editor.view.dispatch(tr);
            replaced = true;
          }
        });
      }

      this._setStatus(
        `✓ Đã tải ảnh lên GitHub (${uploaded.sizeKB} KB · WebP) — không còn chuỗi Base64!`,
        'ok'
      );
    } catch (err) {
      // Gỡ ảnh tạm nếu tải thất bại để không lưu link blob chết
      if (this.editor && !this.editor.isDestroyed) {
        const { doc } = this.editor.view.state;
        doc.descendants((n, pos) => {
          if (n.type.name === 'image' && n.attrs.src === tempUrl) {
            this.editor.view.dispatch(
              this.editor.view.state.tr.delete(pos, pos + n.nodeSize)
            );
          }
        });
      }
      this._setStatus(`✕ ${err.message}`, 'err');
      alert(err.message);
    } finally {
      this.uploadingCount = Math.max(0, this.uploadingCount - 1);
      URL.revokeObjectURL(tempUrl);
    }
  }

  getMarkdown() {
    if (this.isRawMode && this.rawTextarea) {
      return this.rawTextarea.value.normalize('NFC');
    }
    if (!this.editor) return '';
    const rawEditorMd = this.editor.storage.markdown.getMarkdown();
    return restoreSpecialBlocks(rawEditorMd, { ...(this.protectedState || {}), fromTipTap: true });
  }

  close() {
    if (this.editor) {
      this.editor.destroy();
      this.editor = null;
    }
    if (this.container) {
      this.container.innerHTML = '';
    }
    this.isRawMode = false;
    this.uploadingCount = 0;
  }
}

window.MedAtlasWordEditor = new WordEditorController();
