# 词库来源 / Dictionary data

- en-zh.json — 释义、音标、考试标签、词形变化、短语：[ECDICT](https://github.com/skywind3000/ECDICT)（MIT，见 ECDICT-LICENSE.txt）；音节划分：Moby Hyphenator II（Grady Ward，公有领域，Project Gutenberg #3204）；词性变化：[Open English WordNet 2024](https://en-word.net)（CC BY 4.0）。短语按 Tatoeba 英文句子里出现的次数排序。
- examples.json — 例句：[Tatoeba](https://tatoeba.org)（CC BY 2.0 FR，https://creativecommons.org/licenses/by/2.0/fr/）。每句保留了 Tatoeba 句子编号，作者见 https://tatoeba.org/sentences/show/<编号>；改动：只挑了短句，中文转换成了简体。
- 由 scripts/build-dict.mjs 和 scripts/build-dict-extras.py 生成。
