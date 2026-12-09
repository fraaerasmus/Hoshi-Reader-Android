//
//  selection.js
//  Hoshi Reader
//
//  Copyright © 2026 Manhhao.
//  Copyright © 2026 Antimony.
//  SPDX-License-Identifier: GPL-3.0-or-later
//

window.hoshiRubyGeometry = window.hoshiRubyGeometry || {
    isVertical() {
        const reader = window.hoshiReader;
        if (reader && typeof reader.isVertical === 'function') {
            try {
                return !!reader.isVertical();
            } catch {}
        }
        return window.getComputedStyle(document.body).writingMode === "vertical-rl";
    },

    rectObject(rect) {
        const x = rect.x !== undefined ? rect.x : rect.left;
        const y = rect.y !== undefined ? rect.y : rect.top;
        const width = rect.width !== undefined ? rect.width : rect.right - rect.left;
        const height = rect.height !== undefined ? rect.height : rect.bottom - rect.top;
        return { x, y, width, height };
    },

    rectWithBounds(rect) {
        const object = this.rectObject(rect);
        return {
            x: object.x,
            y: object.y,
            width: object.width,
            height: object.height,
            left: rect.left !== undefined ? rect.left : object.x,
            top: rect.top !== undefined ? rect.top : object.y,
            right: rect.right !== undefined ? rect.right : object.x + object.width,
            bottom: rect.bottom !== undefined ? rect.bottom : object.y + object.height,
        };
    },

    unionRect(a, b) {
        const left = Math.min(a.left, b.left);
        const top = Math.min(a.top, b.top);
        const right = Math.max(a.right, b.right);
        const bottom = Math.max(a.bottom, b.bottom);
        return { x: left, y: top, width: right - left, height: bottom - top, left, top, right, bottom };
    },

    rangesOverlap(aStart, aEnd, bStart, bEnd, tolerance) {
        return bStart <= aEnd + tolerance && bEnd >= aStart - tolerance;
    },

    rangeOverlapAmount(aStart, aEnd, bStart, bEnd) {
        return Math.min(aEnd, bEnd) - Math.max(aStart, bStart);
    },

    rangesSubstantiallyOverlap(aStart, aEnd, bStart, bEnd) {
        const overlap = this.rangeOverlapAmount(aStart, aEnd, bStart, bEnd);
        const shorter = Math.min(aEnd - aStart, bEnd - bStart);
        return shorter > 0 && overlap > shorter / 2;
    },

    rubyForNode(node) {
        const el = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node;
        return el?.closest ? el.closest('ruby') : null;
    },

    rubyTextRects(node) {
        const ruby = this.rubyForNode(node);
        if (!ruby) return [];
        const rects = [];
        ruby.querySelectorAll('rt').forEach((rt) => {
            Array.from(rt.getClientRects()).forEach((rect) => rects.push(rect));
        });
        return rects;
    },

    rubyRectMatchesBase(baseRect, rubyRect) {
        const ruby = this.rectWithBounds(rubyRect);
        const minimumOverlap = 1;
        if (this.isVertical()) {
            return this.rangeOverlapAmount(baseRect.top, baseRect.bottom, ruby.top, ruby.bottom) > minimumOverlap;
        }
        return this.rangeOverlapAmount(baseRect.left, baseRect.right, ruby.left, ruby.right) > minimumOverlap;
    },

    clippedRubyRectForBase(baseRect, rubyRect) {
        const ruby = this.rectWithBounds(rubyRect);
        if (this.isVertical()) {
            const top = Math.max(baseRect.top, ruby.top);
            const bottom = Math.min(baseRect.bottom, ruby.bottom);
            if (bottom <= top) return null;
            return {
                x: ruby.left,
                y: top,
                width: ruby.right - ruby.left,
                height: bottom - top,
                left: ruby.left,
                top,
                right: ruby.right,
                bottom,
            };
        }
        const left = Math.max(baseRect.left, ruby.left);
        const right = Math.min(baseRect.right, ruby.right);
        if (right <= left) return null;
        return {
            x: left,
            y: ruby.top,
            width: right - left,
            height: ruby.bottom - ruby.top,
            left,
            top: ruby.top,
            right,
            bottom: ruby.bottom,
        };
    },

    rubyAwareRect(rect, node) {
        const rubyRects = this.rubyTextRects(node);
        if (!rubyRects.length) return this.rectObject(rect);
        const base = this.rectWithBounds(rect);
        let result = base;
        rubyRects.forEach((rubyRect) => {
            if (this.rubyRectMatchesBase(base, rubyRect)) {
                const clipped = this.clippedRubyRectForBase(base, rubyRect);
                if (clipped) {
                    result = this.unionRect(result, clipped);
                }
            }
        });
        return this.rectObject(result);
    },

    rectsForRange(range) {
        let rects = Array.from(range.getClientRects());
        if (!rects.length) {
            const fallback = range.getBoundingClientRect();
            if (fallback?.width > 0 && fallback?.height > 0) rects = [fallback];
        }
        return rects
            .map((rect) => this.rubyAwareRect(rect, range.startContainer))
            .filter((rect) => rect.width > 0 && rect.height > 0);
    },

    inlineRectsTouch(a, b) {
        const tolerance = 0.5;
        if (this.isVertical()) {
            return this.rangesSubstantiallyOverlap(a.x, a.x + a.width, b.x, b.x + b.width) &&
                b.y <= a.y + a.height + tolerance &&
                b.y + b.height >= a.y - tolerance;
        }
        return this.rangesSubstantiallyOverlap(a.y, a.y + a.height, b.y, b.y + b.height) &&
            b.x <= a.x + a.width + tolerance &&
            b.x + b.width >= a.x - tolerance;
    },

    mergeInlineRects(rects) {
        const merged = [];
        rects.forEach((rect) => {
            const current = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
            const previous = merged[merged.length - 1];
            if (previous && this.inlineRectsTouch(previous, current)) {
                const left = Math.min(previous.x, current.x);
                const top = Math.min(previous.y, current.y);
                const right = Math.max(previous.x + previous.width, current.x + current.width);
                const bottom = Math.max(previous.y + previous.height, current.y + current.height);
                previous.x = left;
                previous.y = top;
                previous.width = right - left;
                previous.height = bottom - top;
            } else {
                merged.push(current);
            }
        });
        return merged;
    },
};

window.hoshiSelection = {
    selection: null,
    shiftScan: { active: false, length: 16, pointer: null, rafPending: false },
    options: {
        bridge: 'webkit',
        language: 'ja',
        linkTapResult: null,
        imageTapResult: null,
        rubyAwareRects: false,
        scaleRects: true,
    },
    scanDelimiters: '。、！？…‥「」『』（）()【】〈〉《》〔〕｛｝{}［］[]：；:;，,.─\n\r',
    sentenceDelimiters: '。！？.!?\n\r',
    trailingSentenceChars: '。、！？」』）)】〉》〕｝}］]',
    brackets: {'「':'」', '『': '』', '（':'）', '(':')', '【':'】', '〈':'〉', '《':'》', '〔':'〕', '｛':'｝', '{':'}', '［':'］', '[':']'},

    configure(options = {}) {
        this.options = { ...this.options, ...options };
        const policies = window.hoshiSelectionLanguagePolicies;
        const policy = policies?.[this.options.language] || policies?.default;
        this.languagePolicy = policy;
        const bindCharacterBoundary = fn => fn
            ? char => fn.call(policy, char, this)
            : () => true;
        const bindTextBoundary = (fn, characterBoundary) => {
            if (fn) return (text, offset, char) => fn.call(policy, text, offset, this, char);
            if (characterBoundary) return (text, offset, char = this.codePointAt(text, offset)) =>
                characterBoundary.call(policy, char, this);
            return () => true;
        };
        const scan = policy?.isScanBoundary;
        const hit = policy?.isHitBoundary || scan;
        const wordStart = policy?.isWordStartBoundary || hit;
        this.isScanBoundary = bindCharacterBoundary(scan);
        this.isHitBoundary = bindCharacterBoundary(hit);
        this.isWordStartBoundary = bindCharacterBoundary(wordStart);
        this.isScanBoundaryAt = bindTextBoundary(policy?.isScanBoundaryAt, scan);
        this.isHitBoundaryAt = bindTextBoundary(policy?.isHitBoundaryAt, hit);
        this.isWordStartBoundaryAt = bindTextBoundary(policy?.isWordStartBoundaryAt, wordStart);
    },

    postTextSelected(selection) {
        if (this.options.bridge === 'android-reader') {
            const bridge = window.HoshiTextSelection || globalThis.HoshiTextSelection;
            bridge?.postMessage?.(JSON.stringify(selection));
            return;
        }
        window.webkit?.messageHandlers?.textSelected?.postMessage(selection);
    },

    linkTapResult() {
        return this.options.linkTapResult;
    },

    imageTapResult() {
        return this.options.imageTapResult;
    },

    isVertical() {
        return window.hoshiRubyGeometry?.isVertical?.() ??
            (window.getComputedStyle(document.body).writingMode === "vertical-rl");
    },

    contentViewport() {
        return window.hoshiReader?.contentViewport?.() ??
            { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    },

    clipToContentViewport(rect) {
        const viewport = window.hoshiReader?.contentViewport?.();
        if (!viewport) return rect;
        const left = Math.max(viewport.left, rect.x);
        const top = Math.max(viewport.top, rect.y);
        const right = Math.min(viewport.right, rect.x + rect.width);
        const bottom = Math.min(viewport.bottom, rect.y + rect.height);
        return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
    },

    selectionStartForHit(hit) {
        const policy = this.languagePolicy;
        if (!policy) return hit;
        const normalizedHit = {
            ...hit,
            offset: this.codePointStartOffset(hit.node?.textContent || '', hit.offset),
        };
        return policy.selectionStartForHit ? policy.selectionStartForHit(normalizedHit, this) : normalizedHit;
    },

    findWordStart(hit) {
        const text = hit.node.textContent;
        let offset = this.codePointStartOffset(text, hit.offset);
        while (offset > 0) {
            const previous = this.previousCodePointStartOffset(text, offset);
            if (this.isWordStartBoundaryAt(text, previous)) {
                break;
            }
            offset = previous;
        }
        return { node: hit.node, offset };
    },

    codePointStartOffset(text, offset) {
        if (offset > 0 &&
            offset < text.length &&
            text.charCodeAt(offset) >= 0xDC00 &&
            text.charCodeAt(offset) <= 0xDFFF &&
            text.charCodeAt(offset - 1) >= 0xD800 &&
            text.charCodeAt(offset - 1) <= 0xDBFF) {
            return offset - 1;
        }
        return Math.max(0, Math.min(offset, text.length));
    },

    nextCodePointOffset(text, offset) {
        const start = this.codePointStartOffset(text, offset);
        if (start >= text.length) return text.length;
        const codePoint = text.codePointAt(start);
        if (codePoint === undefined) return text.length;
        return start + (codePoint > 0xffff ? 2 : 1);
    },

    previousCodePointStartOffset(text, offset) {
        if (offset <= 0) return 0;
        return this.codePointStartOffset(text, offset - 1);
    },

    codePointAt(text, offset) {
        const start = this.codePointStartOffset(text, offset);
        const codePoint = text.codePointAt(start);
        return codePoint === undefined ? '' : String.fromCodePoint(codePoint);
    },

    isFurigana(node) {
        const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
        return !!el?.closest('rt, rp');
    },

    setupFurigana(mode, root = document) {
        if (mode !== 'Toggle') return;
        root.querySelectorAll('ruby').forEach(ruby => {
            if (ruby.querySelector('rt')) ruby.classList.add('furigana-hidden');
        });
    },

    revealFurigana(ruby) {
        const group = [ruby];
        for (const direction of ['previousSibling', 'nextSibling']) {
            let node = ruby[direction];
            while (node && (node.localName === 'ruby' ||
                    (node.nodeType === Node.TEXT_NODE && /^[\t\n\r ]*$/.test(node.nodeValue)))) {
                if (node.localName === 'ruby') group.push(node);
                node = node[direction];
            }
        }
        group.forEach(el => el.classList.remove('furigana-hidden'));
        return group;
    },

    findParagraph(node) {
        let el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
        return el?.closest('p, li, .glossary-content, .expr-tag') || this.chapterForNode(node);
    },

    createWalker(rootNode) {
        const root = rootNode || document.body;

        return document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
            acceptNode: (n) => this.isFurigana(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
        });
    },

    inCharRange(charRange, x, y) {
        const rects = charRange.getClientRects();
        if (rects.length) {
            for (const rect of rects) {
                if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
                    return true;
                }
            }
            return false;
        }
        const rect = charRange.getBoundingClientRect();
        return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    },

    getCaretRange(x, y, rectX = x, rectY = y) {
        if (document.caretPositionFromPoint) {
            const pos = document.caretPositionFromPoint(x, y);
            if (!pos) {
                return null;
            }

            const range = document.createRange();
            range.setStart(pos.offsetNode, pos.offset);
            range.collapse(true);
            return range;
        } else {
            const element = document.elementFromPoint(x, y);
            if (!element) {
                return null;
            }

            const container = element.closest('p, div, span, ruby, a') || document.body;
            const walker = this.createWalker(container);

            const range = document.createRange();
            let node;
            while (node = walker.nextNode()) {
                for (let i = 0; i < node.textContent.length;) {
                    const end = this.nextCodePointOffset(node.textContent, i);
                    range.setStart(node, i);
                    range.setEnd(node, end);
                    if (this.inCharRange(range, rectX, rectY)) {
                        range.collapse(true);
                        return range;
                    }
                    i = end;
                }
            }
            return document.caretRangeFromPoint(x, y);
        }
    },

    getCharacterAtPoint(x, y, rectX = x, rectY = y) {
        const range = this.getCaretRange(x, y, rectX, rectY);
        if (!range) {
            return null;
        }

        const node = range.startContainer;
        if (node.nodeType !== Node.TEXT_NODE) {
            return null;
        }

        if (this.isFurigana(node)) {
            return null;
        }

        const text = node.textContent;
        const caret = range.startOffset;

        for (const offset of [caret, caret - 1, caret + 1]) {
            if (offset < 0 || offset >= text.length) {
                continue;
            }

            const start = this.codePointStartOffset(text, offset);
            const end = this.nextCodePointOffset(text, start);
            const charRange = document.createRange();
            charRange.setStart(node, start);
            charRange.setEnd(node, end);
            if (this.inCharRange(charRange, rectX, rectY)) {
                if (this.isHitBoundaryAt(text, start)) {
                    return null;
                }
                return { node, offset: start };
            }
        }

        return null;
    },

    getSentenceContext(startNode, startOffset) {
        const container = this.findParagraph(startNode) || document.body;
        const walker = this.createWalker(container);

        walker.currentNode = startNode;
        const partsBefore = [];
        let node = startNode;
        let limit = startOffset;

        while (node) {
            const text = node.textContent;
            let foundStart = false;
            for (let i = limit - 1; i >= 0; i--) {
                if (this.sentenceDelimiters.includes(text[i])) {
                    partsBefore.push(text.slice(i + 1, limit));
                    foundStart = true;
                    break;
                }
            }

            if (foundStart) {
                break;
            }

            partsBefore.push(text.slice(0, limit));
            node = walker.previousNode();
            if (node) limit = node.textContent.length;
        }

        walker.currentNode = startNode;
        const partsAfter = [];
        node = startNode;
        let start = startOffset;

        while (node) {
            const text = node.textContent;
            let foundEnd = false;

            for (let i = start; i < text.length; i++) {
                if (this.sentenceDelimiters.includes(text[i])) {
                    let end = i + 1;

                    while (end < text.length) {
                        if (!this.trailingSentenceChars.includes(text[end])) break;
                        end += 1;
                    }
                    partsAfter.push(text.slice(start, end));
                    foundEnd = true;
                    break;
                }
            }

            if (foundEnd) {
                break;
            }

            partsAfter.push(text.slice(start));

            node = walker.nextNode();
            start = 0;
        }

        const beforeText = partsBefore.reverse().join('');
        const rawSentence = beforeText + partsAfter.join('');
        const leadingTrim = rawSentence.length - rawSentence.trimStart().length;
        let selectedOffset = Math.max(0, beforeText.length - leadingTrim);
        let sentence = rawSentence.trim();

        const closeBrackets = new Set(Object.values(this.brackets));
        const openBrackets = new Set(Object.keys(this.brackets));
        let stack = [];
        let unmatchedClose = [];

        for (let i = 0; i < sentence.length; i++) {
            const ch = sentence[i];
            if (openBrackets.has(ch)) {
                stack.push(ch);
            } else if (closeBrackets.has(ch)) {
                if (stack.length > 0 && this.brackets[stack[stack.length-1]] === ch) {
                    stack.pop();
                } else {
                    unmatchedClose.push(ch);
                }
            }
        }

        let startSlice = 0;
        while (stack.length > 0 && startSlice < sentence.length - 1) {
            // Stack consists of unmatched open brackets arranged from start to end
            if (stack[0] === sentence[startSlice]) {
                stack.shift();
            } else break;
            startSlice++;
        }

        let endSlice = sentence.length - 1;
        let endIdx = sentence.length - 1;
        while (unmatchedClose.length > 0 && endIdx > startSlice) {
            if (unmatchedClose[unmatchedClose.length - 1] === sentence[endIdx]) {
                unmatchedClose.pop();
                endSlice = endIdx - 1;
            // sentenceDelimiters used as trailingSentenceDelimiters as it does not have any overlap with brackets
            } else if (!this.sentenceDelimiters.includes(sentence[endIdx])) break;
            endIdx--;
        }
        const sliced = sentence.slice(startSlice, endSlice + 1);
        const slicedLeadingTrim = sliced.length - sliced.trimStart().length;
        selectedOffset = Math.max(0, selectedOffset - startSlice - slicedLeadingTrim);
        return {
            sentence: sliced.trim(),
            sentenceOffset: selectedOffset,
        };
    },

    getSentence(startNode, startOffset) {
        return this.getSentenceContext(startNode, startOffset).sentence;
    },

    selectText(x, y, maxLength, rectX = x, rectY = y) {
        this.lastTapWasText = false;
        const viewport = window.hoshiReader?.contentViewport?.();
        if (viewport && (x < viewport.left || x >= viewport.right || y < viewport.top || y >= viewport.bottom)) {
            this.clearSelection();
            return null;
        }
        const hitElement = document.elementFromPoint(x, y);
        if (hitElement?.closest('a')) {
            return this.linkTapResult();
        }
        if (hitElement?.closest('img, image, .blur-wrapper')) {
            return this.imageTapResult();
        }
        const furigana = hitElement?.closest('ruby.furigana-hidden');
        if (furigana) {
            this.revealFurigana(furigana);
            this.clearSelection();
            return 'furigana';
        }
        const rawHit = this.getCharacterAtPoint(x, y, rectX, rectY);

        if (!rawHit) {
            this.clearSelection();
            return null;
        }
        this.lastTapWasText = true;
        const hit = this.selectionStartForHit(rawHit);

        if (this.selection &&
            hit.node === this.selection.startNode &&
            hit.offset === this.selection.startOffset) {
            this.clearSelection();
            return null;
        }

        return this.selectAtHit(hit, maxLength, { x: rectX, y: rectY });
    },

    /**
     * Selects from [hit] on, as a tap there would, and posts it for lookup. [anchor] is the point the
     * popup hangs off; without one it hangs off the word's first character.
     */
    selectAtHit(hit, maxLength, anchor = null) {
        const projection = this.options.textProjection;
        this.clearSelection();

        const container = this.findParagraph(hit.node) || document.body;
        const walker = this.createWalker(container);

        let text = '';
        let node = hit.node;
        let offset = hit.offset;
        let ranges = [];

        walker.currentNode = node;
        while (text.length < maxLength && node) {
            const content = node.textContent;
            const start = offset;

            while (offset < content.length && text.length < maxLength) {
                const char = this.codePointAt(content, offset);
                // Plain spaces are collected so multi-word entries (e.g. "coup de main")
                // reach the lookup engine, which keeps the longest matching substring.
                // Gated by the scanMultiWordPhrases setting; the zh/ko policies keep their own space rules.
                const crossSpace = char === ' ' && window.scanMultiWordPhrases !== false &&
                    !['zh', 'ko'].includes(this.options.language);
                if (!crossSpace && this.isScanBoundaryAt(content, offset, char)) {
                    break;
                }
                text += char;
                offset += char.length;
            }

            if (offset > start) {
                ranges.push({ node, start, end: offset });
            }

            if (offset < content.length || text.length >= maxLength) {
                break;
            }

            node = walker.nextNode();
            offset = 0;
        }

        if (!text) {
            return null;
        }
        const visibleRanges = ranges;
        if (!visibleRanges?.length) {
            return null;
        }

        this.selection = {
            startNode: hit.node,
            startOffset: hit.offset,
            ranges: visibleRanges,
            semanticRanges: ranges,
            text
        };

        const sentenceContext = this.getSentenceContext(hit.node, hit.offset);
        const normalizedOffset = window.hoshiReader
                ? this.getNormalizedOffset(hit.node, hit.offset)
                : null;
        this.postTextSelected({
            text,
            sentence: sentenceContext.sentence,
            rect: this.getSelectionRect(anchor?.x ?? Number.NaN, anchor?.y ?? Number.NaN),
            chapterIndex: this.chapterIndex(hit.node),
            normalizedOffset,
            sentenceOffset: sentenceContext.sentenceOffset
        });

        return text;
    },

    getSelectionRect(x, y) {
        if (!this.selection?.ranges.length) {
            return null;
        }

        const first = this.selection.ranges[0];
        const end = this.nextCodePointOffset(first.node.textContent, first.start);
        const range = document.createRange();
        range.setStart(first.node, first.start);
        range.setEnd(first.node, end);

        const rects = this.rectsForRange(range);
        const rect = rects.find(rect => x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height) ??
            rects[0] ??
            window.hoshiRubyGeometry.rectObject(range.getBoundingClientRect());
        return this.selectionRectForBridge(this.clipToContentViewport(rect) ?? rect);
    },

    selectionRects(charCount) {
        if (!this.selection?.ranges.length) {
            return [];
        }

        const rects = [];
        for (const range of this.selectionCharacterRanges(charCount)) {
            this.rectsForRange(range).forEach((rect) => rects.push(rect));
        }

        const merged = this.mergeSelectionRects(rects);
        const visible = this.options.rubyAwareRects ? this.unifyVerticalColumnRects(merged) : merged;
        return visible.map(rect => this.clipToContentViewport(rect)).filter(Boolean);
    },

    rectsForRange(range) {
        if (this.options.rubyAwareRects) {
            return window.hoshiRubyGeometry.rectsForRange(range);
        }
        const rects = Array.from(range.getClientRects());
        if (!rects.length) {
            const fallback = range.getBoundingClientRect();
            if (fallback?.width > 0 && fallback?.height > 0) rects.push(fallback);
        }
        return rects
            .map((rect) => window.hoshiRubyGeometry.rectObject(rect))
            .filter((rect) => rect.width > 0 && rect.height > 0);
    },

    selectionRectForBridge(rect) {
        if (!this.options.scaleRects) {
            return rect;
        }
        if (window.hoshiPopupGeometry?.bridgeSelectionRect) {
            return window.hoshiPopupGeometry.bridgeSelectionRect(rect);
        }
        const scale = window.getButtonRectScale?.() ?? 1;
        const scrollX = window.scrollX || 0;
        const scrollY = window.scrollY || 0;
        return {
            x: (rect.x + scrollX) * scale - scrollX,
            y: (rect.y + scrollY) * scale - scrollY,
            width: rect.width * scale,
            height: rect.height * scale
        };
    },

    highlightSelection(charCount) {
        if (!this.selection?.ranges.length) {
            return;
        }

        const highlights = this.selectionCharacterRanges(charCount);
        CSS.highlights?.set('hoshi-selection', new Highlight(...highlights));
    },

    selectionCharacterRanges(charCount) {
        if (!this.selection?.ranges.length) {
            return [];
        }
        // Native reports how much of the selection the dictionary matched; the word cursor steps by that.
        window.hoshiWordCursor?.noteSelection(this.selection, charCount);

        const ranges = [];
        let remaining = charCount;

        for (const r of this.selection.ranges) {
            if (remaining <= 0) {
                break;
            }

            let start = r.start;
            let end = start;
            while (end < r.end && remaining > 0) {
                const char = String.fromCodePoint(r.node.textContent.codePointAt(end));
                end += char.length;
                remaining--;

                const range = document.createRange();
                range.setStart(r.node, start);
                range.setEnd(r.node, end);
                ranges.push(range);
                start = end;
            }
        }

        return ranges;
    },

    mergeSelectionRects(rects) {
        const merged = [];

        for (const rect of rects) {
            const current = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
            const previous = merged[merged.length - 1];
            if (previous && this.selectionRectsTouch(previous, current)) {
                const left = Math.min(previous.x, current.x);
                const top = Math.min(previous.y, current.y);
                const right = Math.max(previous.x + previous.width, current.x + current.width);
                const bottom = Math.max(previous.y + previous.height, current.y + current.height);
                previous.x = left;
                previous.y = top;
                previous.width = right - left;
                previous.height = bottom - top;
            } else {
                merged.push(current);
            }
        }

        return merged;
    },

    selectionRectsTouch(a, b) {
        if (this.options.rubyAwareRects) {
            return window.hoshiRubyGeometry.inlineRectsTouch(a, b);
        }
        const tolerance = 0.5;
        if (this.isVertical()) {
            return Math.abs(a.x - b.x) <= tolerance &&
                Math.abs(a.width - b.width) <= tolerance &&
                b.y <= a.y + a.height + tolerance &&
                b.y + b.height >= a.y - tolerance;
        }
        return Math.abs(a.y - b.y) <= tolerance &&
            Math.abs(a.height - b.height) <= tolerance &&
            b.x <= a.x + a.width + tolerance &&
            b.x + b.width >= a.x - tolerance;
    },

    unifyVerticalColumnRects(rects) {
        if (!this.isVertical() || !rects.length) return rects;
        const groups = [];
        const groupForIndex = new Array(rects.length);
        rects.forEach((rect, index) => {
            const left = rect.x;
            const right = rect.x + rect.width;
            let group = null;
            for (const candidate of groups) {
                if (window.hoshiRubyGeometry.rangesSubstantiallyOverlap(left, right, candidate.left, candidate.right)) {
                    group = candidate;
                    break;
                }
            }
            if (group) {
                group.left = Math.min(group.left, left);
                group.right = Math.max(group.right, right);
            } else {
                group = { left, right };
                groups.push(group);
            }
            groupForIndex[index] = group;
        });
        return rects.map((rect, index) => {
            const group = groupForIndex[index];
            return { x: group.left, y: rect.y, width: group.right - group.left, height: rect.height };
        });
    },

    chapterForNode(node) {
        return window.hoshiReader?.chapterForNode?.(node) ?? null;
    },

    chapterIndex(node) {
        const section = this.chapterForNode(node);
        return section ? Number(section.dataset.hoshiChapter) : null;
    },

    getNormalizedOffset(targetNode, offset) {
        let count = window.hoshiReader.nodeStartOffsets.get(targetNode) ?? 0;
        const text = targetNode.textContent;
        const targetOffset = this.codePointStartOffset(text, offset);
        for (let i = 0; i < targetOffset;) {
            const char = String.fromCodePoint(text.codePointAt(i));
            if (window.hoshiReader.isMatchableChar(char)) {
                count++;
            }
            i += char.length;
        }
        return count;
    },

    nativeMenuAnchorRequest: null,
    nativeMenuRecovery: null,
    nativeMenuRecoveryReplay: null,
    nativeMenuRecoverySequence: 0,

    recoverNativeSelectionMenu(event) {
        const bridge = window.HoshiNativeSelection;
        // Chromium's handle adjustments report pointerType "mouse", button -1.
        // A touch/pen contextmenu belongs to a long press still in progress:
        // injecting another DOWN would interrupt it before the user's release.
        if (this.options.bridge !== 'android-reader' || !bridge?.recoverMenu ||
            !event.isTrusted || event.pointerType !== 'mouse' || event.button === 2) return;
        // Chromium can repeat the same bad anchor for the recovery long press.
        // Let that gesture open its menu instead of recursively replacing it.
        if (this.nativeMenuRecoveryReplay !== null) return;
        const selection = window.getSelection();
        if (!selection || selection.isCollapsed || !selection.rangeCount || !selection.toString()) return;
        const range = selection.getRangeAt(0);
        const selectedCaretAt = (x, y) => {
            const caret = document.caretRangeFromPoint(x, y);
            return caret && !caret.startContainer.parentElement?.closest('rt, rp') &&
                range.comparePoint(caret.startContainer, caret.startOffset) === 0;
        };
        const viewport = this.contentViewport();
        if (event.clientX >= viewport.left && event.clientX < viewport.right &&
            event.clientY >= viewport.top && event.clientY < viewport.bottom &&
            selectedCaretAt(event.clientX, event.clientY)) return;
        // Chromium can use a previous column's caret coordinates after a handle
        // drag. Recover only at a visible point verified to belong to this range.
        const endpoints = [true, false].map(start => {
            const caret = range.cloneRange();
            caret.collapse(start);
            const rect = caret.getBoundingClientRect();
            return { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 };
        });
        let point = null, clearance = -1;
        const vertical = this.isVertical();
        for (const rect of range.getClientRects()) {
            const left = Math.max(viewport.left, rect.left), top = Math.max(viewport.top, rect.top);
            const right = Math.min(viewport.right, rect.right), bottom = Math.min(viewport.bottom, rect.bottom);
            if (right <= left || bottom <= top) continue;
            // A vertical start handle extends into a short selected glyph from
            // the right. Its left interior stays above the end handle instead.
            const x = vertical ? Math.min(left + 1, (left + right) / 2) : (left + right) / 2;
            const y = (top + bottom) / 2;
            // A fragmented range's first glyph can overlap the native start
            // handle. Pressing it re-enters handle dragging and keeps the menu
            // hidden. Prefer the selected fragment furthest from both carets.
            const distance = Math.min(...endpoints.map(p => (x - p.x) ** 2 + (y - p.y) ** 2));
            if (distance <= clearance || !selectedCaretAt(x, y)) continue;
            point = { x, y, viewportWidth: innerWidth };
            clearance = distance;
        }
        if (!point) return;
        const id = ++this.nativeMenuRecoverySequence;
        this.nativeMenuRecovery = { id, point,
            endpoints: [selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset] };
        event.preventDefault();
        bridge.recoverMenu(id, this.options.nativeSelectionToken);
    },

    takeNativeMenuRecovery(id, anchorRequest) {
        if (this.nativeMenuRecovery?.id !== id) return null;
        this.nativeMenuAnchorRequest = anchorRequest;
        const recovery = this.nativeMenuRecovery;
        this.nativeMenuRecovery = null;
        this.nativeMenuRecoveryReplay = recovery;
        return recovery.point;
    },

    cancelNativeMenuRecoveryReplay(id, documentToken) {
        if (this.options.nativeSelectionToken !== documentToken) return;
        if (this.nativeMenuRecoveryReplay?.id === id) this.nativeMenuRecoveryReplay = null;
        if (this.nativeMenuRecovery?.id === id) this.nativeMenuRecovery = null;
    },

    invalidateNativeMenuAnchor(selectionChanged = false) {
        const recovery = this.nativeMenuRecovery || this.nativeMenuRecoveryReplay;
        const selection = selectionChanged && recovery ? window.getSelection() : null;
        if (recovery && selection && !selection.isCollapsed) {
            const endpoints = [selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset];
            // A handle's contextmenu can precede its final duplicate selectionchange.
            // Keep the queued point/replay until the endpoints actually change.
            if (recovery.endpoints.every((value, index) => value === endpoints[index])) return;
        }
        this.nativeMenuRecovery = null;
        this.nativeMenuRecoveryReplay = null;
        const request = this.nativeMenuAnchorRequest;
        if (request == null) return;
        this.nativeMenuAnchorRequest = null;
        window.HoshiNativeSelection?.invalidateMenuAnchor(request, this.options.nativeSelectionToken);
    },

    nativeSelectionMenuRect(request) {
        this.nativeMenuAnchorRequest = request ?? null;
        const selection = window.getSelection();
        if (!selection || selection.isCollapsed || !selection.rangeCount || !selection.toString()) return null;
        // Read only when Android receives an unusable native menu anchor, never
        // while tracking selection handles. Match its endpoint-based placement:
        // the intervening columns can fill the screen while both handles are
        // near the top, especially when the end includes a paragraph's period.
        const range = selection.getRangeAt(0);
        let bounds = null;
        const viewport = this.contentViewport();
        const includeRect = rect => {
            const left = Math.max(viewport.left, rect.left), top = Math.max(viewport.top, rect.top);
            const right = Math.min(viewport.right, rect.right), bottom = Math.min(viewport.bottom, rect.bottom);
            if (right <= left || bottom <= top) return;
            if (!bounds) bounds = { left, top, right, bottom, viewportWidth: innerWidth };
            else {
                bounds.left = Math.min(bounds.left, left);
                bounds.top = Math.min(bounds.top, top);
                bounds.right = Math.max(bounds.right, right);
                bounds.bottom = Math.max(bounds.bottom, bottom);
            }
        };
        for (const start of [true, false]) {
            const caret = range.cloneRange();
            caret.collapse(start);
            const rect = caret.getBoundingClientRect();
            if (rect.right <= rect.left && rect.bottom <= rect.top) continue;
            // A caret has zero extent in the writing direction. Keep its anchor
            // nonempty so Android can position the floating menu.
            includeRect({ left: rect.left, top: rect.top,
                right: Math.max(rect.right, rect.left + 1), bottom: Math.max(rect.bottom, rect.top + 1) });
        }
        if (bounds) return bounds;
        // Both endpoints may be offscreen or have no geometry at element
        // boundaries. In that case use the remaining visible selected fragments.
        for (const rect of range.getClientRects()) includeRect(rect);
        return bounds;
    },

    nativeSelectionContext() {
        const selection = window.getSelection();
        if (!selection || !selection.rangeCount) return null;
        const range = selection.getRangeAt(0);
        if (range.collapsed) return null;
        const segments = window.hoshiReaderDomText.selectedTextSegments(range);
        if (!segments.length) return null;
        const first = { node: segments[0].node, offset: segments[0].start };
        const hit = first;
        if (!hit) return null;
        const context = this.getSentenceContext(hit.node, hit.offset);
        const rect = range.getBoundingClientRect();
        return {
            text: segments.map(({ node, start, end }) => node.textContent.slice(start, end)).join(''),
            sentence: context.sentence,
            sentenceOffset: context.sentenceOffset,
            chapterIndex: this.chapterIndex(hit.node),
            normalizedOffset: this.getNormalizedOffset(hit.node, hit.offset),
            rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
        };
    },

    clearSelection() {
        window.getSelection()?.removeAllRanges();
        CSS.highlights?.get('hoshi-selection')?.clear();
        this.selection = null;
    },

    // Yomitan-style scan-on-hover. Native drives both inputs at the Activity level (works
    // regardless of WebView focus): setScanModifier = Shift state, setScanPointer = cursor.
    setScanModifier(active, length) {
        this.shiftScan.active = !!active;
        if (typeof length === 'number' && length > 0) {
            this.shiftScan.length = length;
        }
        if (this.shiftScan.active) {
            this.scheduleShiftScan();
        }
    },

    // Live cursor pushed by native in raw device px; convert to CSS px via devicePixelRatio.
    setScanPointer(deviceX, deviceY) {
        const ratio = window.devicePixelRatio || 1;
        this.shiftScan.pointer = { x: deviceX / ratio, y: deviceY / ratio };
        if (this.shiftScan.active) {
            this.scheduleShiftScan();
        }
    },

    scheduleShiftScan() {
        if (this.shiftScan.rafPending) return;
        this.shiftScan.rafPending = true;
        const self = this;
        requestAnimationFrame(() => {
            self.shiftScan.rafPending = false;
            self.runShiftScan();
        });
    },

    runShiftScan() {
        const state = this.shiftScan;
        if (window.scanWithShiftKey === false || !state.active || !state.pointer) return;
        const hit = this.getCharacterAtPoint(state.pointer.x, state.pointer.y);
        if (!hit) return;
        // Skip when the pointer is still over the already-selected word: avoids the
        // same-word toggle-clear in selectText and redundant lookups.
        if (this.selection &&
            hit.node === this.selection.startNode &&
            hit.offset === this.selection.startOffset) {
            return;
        }
        this.selectText(state.pointer.x, state.pointer.y, state.length);
    }
};

/**
 * Keys walk the text word by word with the popup following. A word ends where the dictionary's
 * best match ends, so the cursor and a tap on the same character look up the same text; a spot
 * the dictionary does not know is one character, or a whole word in a spaced language.
 */
window.hoshiWordCursor = {
    /** Starts already visited, so going back retraces them. */
    history: [],
    /** The start the popup is open on, or null. */
    current: null,
    /** Code points the last lookup matched, filled in when native highlights the selection. */
    lastMatchLength: 0,
    /** The last word looked up, by key or by tap, so the next pick can carry on from it. */
    lastStart: null,
    /** The audiobook sentence the last pick started from; a new one wins over carrying on. */
    lastCueId: null,

    /**
     * Opens the popup on a first word: of the audiobook sentence if it changed since the last pick,
     * else after the last word looked up while that is still on screen, else of the audiobook
     * sentence, else of the first visible line.
     */
    start(maxLength) {
        const selection = window.hoshiSelection;
        // VN reads its text from its own stream; a DOM hit here would be the wrong text.
        if (!selection || selection.options.textProjection) return false;
        const cueId = window.hoshiReader?.activeCueId || null;
        const cueChanged = cueId !== null && cueId !== this.lastCueId;
        this.lastCueId = cueId;
        this.history = [];
        const resumed = cueChanged ? null : this.afterLastStart();
        const hit = resumed || this.activeCueStart() || this.firstVisibleStart();
        return hit ? this.open(this.skipForward(hit), maxLength) : false;
    },

    /** Jumps the popup to the first word of the next or previous sentence. */
    nextSentence(maxLength) {
        if (!this.syncToSelection()) return false;
        const hit = this.sentenceStartAfter(this.current);
        if (!hit) return false;
        this.history.push(this.current);
        return this.open(hit, maxLength);
    },

    previousSentence(maxLength) {
        if (!this.syncToSelection()) return false;
        const hit = this.sentenceStartBefore(this.current);
        if (!hit) return false;
        this.history.push(this.current);
        return this.open(hit, maxLength);
    },

    noteSelection(selection, matchLength) {
        this.lastMatchLength = matchLength;
        if (selection) this.lastStart = { node: selection.startNode, offset: selection.startOffset };
    },

    /** The word after the last one looked up, when that is still on screen. */
    afterLastStart() {
        const last = this.lastStart;
        if (!last?.node?.isConnected || !this.isVisible(last)) return null;
        return this.skipForward(this.stepped(last, Math.max(1, this.lastMatchLength)));
    },

    next(maxLength) {
        if (!this.syncToSelection()) return false;
        const selection = window.hoshiSelection;
        let hit = this.skipForward(this.stepped(this.current, Math.max(1, this.lastMatchLength)));
        // A match shorter than the word would snap back to the same word start; move on to the next word.
        if (hit && this.sameStart(selection.selectionStartForHit(hit), this.current)) {
            hit = this.skipForward(this.wordEnd(hit));
        }
        if (!hit) return false;
        this.history.push(this.current);
        return this.open(hit, maxLength);
    },

    previous(maxLength) {
        if (!this.syncToSelection()) return false;
        const hit = this.history.pop() || this.wordBefore(this.current);
        if (!hit) return false;
        return this.open(hit, maxLength);
    },

    open(hit, maxLength) {
        if (!hit) return false;
        const selection = window.hoshiSelection;
        const start = selection.selectionStartForHit(hit);
        this.current = start;
        this.lastStart = start;
        this.lastMatchLength = 0;
        return selection.selectAtHit(start, maxLength) !== null;
    },

    /** A popup opened by a tap is walked from where it was opened; no popup means no cursor. */
    syncToSelection() {
        const selection = window.hoshiSelection?.selection;
        if (!selection) {
            this.current = null;
            this.history = [];
            return false;
        }
        if (selection.startNode !== this.current?.node || selection.startOffset !== this.current?.offset) {
            this.current = { node: selection.startNode, offset: selection.startOffset };
            this.history = [];
        }
        return true;
    },

    activeCueStart() {
        const reader = window.hoshiReader;
        const cueId = reader?.activeCueId;
        if (!cueId) return null;
        // Inline cue targets re-wrap the text, so the wrapper's own text node is the live one.
        const wrapper = reader.sasayakiInlineTargetsForCue?.(cueId)?.[0];
        if (wrapper) {
            const node = window.hoshiSelection.createWalker(wrapper).nextNode();
            return node ? { node, offset: 0 } : null;
        }
        const range = reader.cueSourceRanges?.get(cueId)?.ranges?.[0];
        return range?.node?.isConnected ? { node: range.node, offset: range.start } : null;
    },

    firstVisibleStart() {
        const selection = window.hoshiSelection;
        const walker = selection.createWalker(document.body);
        const range = document.createRange();
        let node;
        while ((node = walker.nextNode())) {
            range.selectNodeContents(node);
            if (!this.rectVisible(range.getBoundingClientRect())) continue;
            const text = node.textContent;
            for (let offset = 0; offset < text.length; offset = selection.nextCodePointOffset(text, offset)) {
                if (this.isVisible({ node, offset })) return { node, offset };
            }
        }
        return null;
    },

    isVisible(hit) {
        const range = document.createRange();
        range.setStart(hit.node, hit.offset);
        range.setEnd(hit.node, window.hoshiSelection.nextCodePointOffset(hit.node.textContent, hit.offset));
        return this.rectVisible(range.getBoundingClientRect());
    },

    rectVisible(rect) {
        return rect.width > 0 && rect.height > 0 &&
            rect.right > 0 && rect.bottom > 0 && rect.left < window.innerWidth && rect.top < window.innerHeight;
    },

    /** The first word of the sentence after the one [hit] is in; a paragraph break ends a sentence too. */
    sentenceStartAfter(hit) {
        const selection = window.hoshiSelection;
        const walker = selection.createWalker(document.body);
        walker.currentNode = hit.node;
        let node = hit.node;
        let offset = hit.offset;
        for (;;) {
            const text = node.textContent;
            while (offset < text.length) {
                const char = selection.codePointAt(text, offset);
                offset = selection.nextCodePointOffset(text, offset);
                if (selection.sentenceDelimiters.includes(char)) {
                    return this.skipForward(this.skipSentenceEnd({ node, offset }));
                }
            }
            const next = walker.nextNode();
            if (!next) return null;
            const newParagraph = selection.findParagraph(next) !== selection.findParagraph(node);
            node = next;
            offset = 0;
            if (newParagraph) return this.skipForward({ node, offset });
        }
    },

    /** The first word of the sentence [hit] is in, or of the one before when [hit] already is that word. */
    sentenceStartBefore(hit) {
        const start = this.sentenceStart(hit);
        if (start && !this.sameStart(start, hit)) return start;
        const before = this.stepBack(hit);
        return before ? this.sentenceStart(this.skipSentenceEndBack(before)) : null;
    },

    /** The first word of the sentence that holds [hit]. */
    sentenceStart(hit) {
        const selection = window.hoshiSelection;
        const walker = selection.createWalker(document.body);
        walker.currentNode = hit.node;
        let node = hit.node;
        let offset = hit.offset;
        for (;;) {
            const text = node.textContent;
            while (offset > 0) {
                const previous = selection.previousCodePointStartOffset(text, offset);
                if (selection.sentenceDelimiters.includes(selection.codePointAt(text, previous))) {
                    return this.skipForward(this.skipSentenceEnd({ node, offset }));
                }
                offset = previous;
            }
            const previousNode = walker.previousNode();
            if (!previousNode || selection.findParagraph(previousNode) !== selection.findParagraph(node)) {
                return this.skipForward({ node, offset: 0 });
            }
            node = previousNode;
            offset = node.textContent.length;
        }
    },

    /** Past the closing quotes and brackets that trail a sentence's final mark. */
    skipSentenceEnd(hit) {
        const selection = window.hoshiSelection;
        let current = hit;
        for (;;) {
            const text = current.node.textContent;
            if (current.offset >= text.length) return current;
            if (!selection.trailingSentenceChars.includes(selection.codePointAt(text, current.offset))) return current;
            current = { node: current.node, offset: selection.nextCodePointOffset(text, current.offset) };
        }
    },

    /** Back over the marks, brackets and spaces between two sentences, onto the last word of the earlier one. */
    skipSentenceEndBack(hit) {
        let current = hit;
        while (!this.startsWord(current.node.textContent, current.offset)) {
            const before = this.stepBack(current);
            if (!before) return current;
            current = before;
        }
        return current;
    },

    /** The character before [hit], across text nodes; null at the very start. */
    stepBack(hit) {
        const selection = window.hoshiSelection;
        if (hit.offset > 0) {
            return { node: hit.node, offset: selection.previousCodePointStartOffset(hit.node.textContent, hit.offset) };
        }
        const walker = selection.createWalker(document.body);
        walker.currentNode = hit.node;
        let node;
        while ((node = walker.previousNode())) {
            if (node.textContent.length > 0) {
                return { node, offset: selection.previousCodePointStartOffset(node.textContent, node.textContent.length) };
            }
        }
        return null;
    },

    /** [hit] moved by [codePoints] characters, across text nodes; null past the end. */
    stepped(hit, codePoints) {
        if (!hit) return null;
        const selection = window.hoshiSelection;
        const walker = selection.createWalker(document.body);
        walker.currentNode = hit.node;
        let node = hit.node;
        let offset = hit.offset;
        for (let i = 0; i < codePoints; i++) {
            if (offset >= node.textContent.length) {
                node = walker.nextNode();
                if (!node) return null;
                offset = 0;
            }
            offset = selection.nextCodePointOffset(node.textContent, offset);
        }
        return { node, offset };
    },

    /** The first character from [hit] on that a lookup can start at, crossing nodes; null past the end. */
    skipForward(hit) {
        if (!hit) return null;
        const selection = window.hoshiSelection;
        const walker = selection.createWalker(document.body);
        walker.currentNode = hit.node;
        let node = hit.node;
        let offset = hit.offset;
        for (;;) {
            const text = node.textContent;
            while (offset < text.length && !this.startsWord(text, offset)) {
                offset = selection.nextCodePointOffset(text, offset);
            }
            if (offset < text.length) return { node, offset };
            node = walker.nextNode();
            if (!node) return null;
            offset = 0;
        }
    },

    /** The character before [hit] that a lookup can start at; open() then snaps it to its word's start where the language has words. */
    wordBefore(hit) {
        const selection = window.hoshiSelection;
        const walker = selection.createWalker(document.body);
        walker.currentNode = hit.node;
        let node = hit.node;
        let offset = hit.offset;
        for (;;) {
            while (offset > 0) {
                const previous = selection.previousCodePointStartOffset(node.textContent, offset);
                if (this.startsWord(node.textContent, previous)) return { node, offset: previous };
                offset = previous;
            }
            node = walker.previousNode();
            if (!node) return null;
            offset = node.textContent.length;
        }
    },

    /** The first position from [hit] on that is not part of a word, crossing nodes; null past the end. */
    wordEnd(hit) {
        const selection = window.hoshiSelection;
        const walker = selection.createWalker(document.body);
        walker.currentNode = hit.node;
        let node = hit.node;
        let offset = hit.offset;
        for (;;) {
            const text = node.textContent;
            while (offset < text.length && this.startsWord(text, offset)) {
                offset = selection.nextCodePointOffset(text, offset);
            }
            if (offset < text.length) return { node, offset };
            node = walker.nextNode();
            if (!node) return null;
            offset = 0;
        }
    },

    sameStart(a, b) {
        return !!a && !!b && a.node === b.node && a.offset === b.offset;
    },

    startsWord(text, offset) {
        const char = window.hoshiSelection.codePointAt(text, offset);
        return char.trim() !== '' && !window.hoshiSelection.isScanBoundaryAt(text, offset);
    },
};

window.hoshiSelection.configure();

let lastHasSelection = false;
document.addEventListener('contextmenu', event => window.hoshiSelection.recoverNativeSelectionMenu(event));
document.addEventListener('scroll', () => window.hoshiSelection.invalidateNativeMenuAnchor(), true);
window.addEventListener?.('resize', () => window.hoshiSelection.invalidateNativeMenuAnchor());
document.addEventListener('selectionchange', () => {
    window.hoshiSelection.invalidateNativeMenuAnchor(true);
    const s = getSelection();
    const hasSelection = !!s && !s.isCollapsed;
    if (hasSelection === lastHasSelection) return;
    lastHasSelection = hasSelection;
    if (window.hoshiSelection.options.bridge === 'android-reader') {
        // Selection survives native menu dismissal/recreation. Lock locally before
        // notifying Android so handle autoscroll cannot race the bridge callback.
        window.hoshiReader?.setNativeSelectionActive?.(hasSelection);
        window.HoshiNativeSelection?.postMessage(hasSelection, window.hoshiSelection.options.nativeSelectionToken);
    }
    try { window.webkit?.messageHandlers?.selectionState?.postMessage(hasSelection); } catch {}
});
