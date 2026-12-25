// An image alone in its paragraph shows its title as a caption:
//   ![Alt text](/assets/images/photo.jpg "Caption")
export function imageCaptions(md) {
    md.core.ruler.after("inline", "image-captions", ({ tokens, Token }) => {
        tokens.forEach((token, i) => {
            if (token.type !== "inline" || tokens[i - 1]?.type !== "paragraph_open") return;
            const image = token.children[0];
            const title = image?.type === "image" && image.attrGet("title");
            if (!title || token.children.length > 1) return;

            const caption = new Token("html_inline", "", 0);
            caption.content = `<figcaption>${md.utils.escapeHtml(title)}</figcaption>`;
            token.children.push(caption);
            for (const wrapper of [tokens[i - 1], tokens[i + 1]]) {
                wrapper.tag = "figure";
                wrapper.hidden = false; // Compact lists hide their paragraph tags.
            }
        });
    });
}
