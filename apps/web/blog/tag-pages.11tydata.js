// Eleventy collects tag names before drafts are skipped, so a tag used only by
// a draft would otherwise get an empty public page.
export default {
    pagination: {
        before: (tags, data) => tags.filter((tag) => data.collections[tag]?.length > 0),
    },
};
