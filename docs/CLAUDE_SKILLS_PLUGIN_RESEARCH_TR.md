# Claude / ChatGPT araç, skill ve eklenti depoları: Terra uyumluluğu

Araştırma tarihi: 2026-12-18

## Kısa yanıt

Claude için hazırlanmış GitHub depolarının bir kısmı Terra'da yeniden kullanılabilir. `SKILL.md` yönergesi ve metin tabanlı kaynaklar, Agent Skills biçimini izliyorsa taşınabilir niteliktedir. Claude eklentisinin tamamı ise doğrudan Terra'ya takılamaz: eklenti manifesti, Claude'a özel hook'lar, agent tanımları, izin alanları ve MCP sunucuları farklı çalışma zamanlarına bağlıdır. Terra şu an skill keşif/kurulum pazarı veya üçüncü taraf kod çalıştırıcısı sunmuyor; bu belge araştırma ve uyumluluk kararıdır.

## Birbirinden farklı bileşenler

- **Skill:** `SKILL.md` içinde ad, açıklama ve talimatlar; isteğe bağlı `scripts/`, `references/`, `assets/`. Açık Agent Skills spesifikasyonu bu yapıyı tarif ediyor.
- **Claude Code plugin:** Genellikle `.claude-plugin/plugin.json` manifestiyle birlikte skills, agents, hooks ve MCP sunucularını tek bir pakette sunar. Marketplace, paketin keşif/dağıtım kataloğudur.
- **MCP tool/server:** LLM'e tanımlı araçlar sunan ayrı bir süreç veya HTTP hizmetidir. Skill yönergesinden farklı olarak canlı kod ve harici sistem erişimi içerebilir.
- **ChatGPT/Codex skills:** `SKILL.md` düzeniyle önemli ölçüde örtüşür; ancak plugin paketi, tool erişimi ve izinler Terra'da otomatik eşdeğer kazanmaz.

## Claude depoları için uyumluluk

1. Sadece Markdown talimatı ve yerel referans dosyaları kullanan bir skill, lisansı uygunsa Terra skill formatına alınabilir.
2. `scripts/` içeren skill, kod incelemesi, bağımlılık denetimi ve açık kullanıcı onayı olmadan çalıştırılmamalıdır. Güvenilir depoya ait olması tek başına güvenlik kanıtı değildir.
3. `.claude/agents/*.md` tanımları Terra'nın üç adımlı LLM uzman rotasına bire bir eşit değildir; rol talimatı ve model seçimi elle eşlenmelidir.
4. Claude plugin hook'ları, `allowed-tools`, `permissionMode`, Marketplace `plugin.json` ve tool yaşam döngüsü Terra'ya doğrudan taşınamaz. OpenAI'nin göç rehberi de bazı alanları yalnızca metin yönergesine dönüştürdüğünü ve bunun izin sınırı olmadığını açıkça belirtiyor.
5. MCP sunucuları teknik olarak başka istemcilerde de kullanılabilir olabilir; her sunucunun protokolü, kimlik doğrulaması, komutları ve ağ erişimi ayrı incelenmelidir.

## Lisans ve güvenlik kontrolü

Anthropic'in `anthropics/skills` deposu örnekleri beceri biçimini öğrenmek için yararlı bir kaynaktır. Depo açıklaması lisansların içerik/klasör bazında kontrol edilmesini gerektirir; kök depoya bakarak her skill'in kopyalanabileceği varsayılmamalıdır. Örneğin [PDF skill lisansı](https://github.com/anthropics/skills/blob/main/skills/pdf/LICENSE.txt) farklı, kısıtlayıcı koşullar bildiriyor. Kopyalamadan önce ilgili klasörün `LICENSE`/`LICENSE.txt` dosyası ve varlıkların lisansı okunmalı; kaynak gösterme ve lisans şartları korunmalıdır.

Terra'da ileride eklenti içe aktarma tasarlanırsa ilk sürüm şu sınırları korumalıdır: Git kaynağını sabit commit'e pinleme, lisans ve dosya listesi gösterme, `SKILL.md` metnini koddan ayrı inceleme, script/MCP/hook çalıştırmama varsayılanı, ayrı izin beyanı ve her eylem için kullanıcı onayı. İmza tek başına zararsızlığı garanti etmez.

## Kaynaklar

- [Agent Skills biçim spesifikasyonu](https://agentskills.io/specification)
- [Anthropic Skills GitHub deposu ve açıklaması](https://github.com/anthropics/skills)
- [Claude Code plugins genel bakış](https://code.claude.com/docs/en/plugins/overview)
- [Claude Code alt ajanları](https://code.claude.com/docs/en/sub-agents)
- [OpenAI Claude → Codex farkları ve göç tablosu](https://github.com/openai/skills/blob/main/skills/.curated/migrate-to-codex/references/differences.md)
- [OpenAI Claude skill/command göç uygulaması](https://github.com/openai/skills/blob/main/skills/.curated/migrate-to-codex/scripts/migrate/skills.py)

## Terra için karar

Önce açık Agent Skills biçimini hedeflemek ve küçük, lisansı açık, sadece talimat içeren bir skill'i elle gözden geçirmek uygun olur. Claude plugin marketplace'ini olduğu gibi bağlamak veya depodaki script'leri otomatik çalıştırmak uygun değildir. Bu aşamada eklenti kurucu/marketplace kodu eklenmedi; kullanıcının istediği gibi uyumluluk araştırması kayda geçirildi.
