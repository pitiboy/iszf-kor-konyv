---
description: Egy issue elvégzése a projekt szabályai szerint. Használat: /issue-munka 12
---

Dolgozd fel a(z) #$ARGUMENTS issue-t:

1. Olvasd el: `gh api repos/pitiboy/iszf-kor-konyv/issues/$ARGUMENTS`. Ha `döntés` címkéje van, ne dönts: gyűjtsd össze az opciókat, írj javaslatot megjegyzésként, és állj meg.
2. Tervezd meg röviden a változtatást, és nézd meg, melyik repót érinti (kód vagy tartalom). A tartalomrepóban annak `CLAUDE.md`-je érvényes.
3. Végezd el, kicsi commitokkal; az üzenetben `#$ARGUMENTS`, az utolsóban `Closes #$ARGUMENTS`, ha kész.
4. Futtasd a `/ellenorzes` lépéseit.
5. Írj az issue-ra magyar nyelvű megjegyzést: mi készült el, mi maradt, mit kell kézzel megcsinálni.
