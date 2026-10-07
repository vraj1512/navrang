package com.seuic.uhf;

import java.util.List;

public interface IReadTagsListener {
    void tagsRead(List<EPC> tags);
}
