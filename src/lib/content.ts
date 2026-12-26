/**
 * Long-form copy for the information pages (legal notice, terms of sale,
 * privacy, returns, FAQ, about), in French and Arabic.
 *
 * Inline syntax, resolved by `<Rich>` in components/InfoKit:
 *   {key}           shop variable (see `useInfoVars`); empty values render a visible blank
 *   [label](view)   internal link to a page: home, catalog, orders or any info page
 *   **text**        emphasis
 *
 * Variables: brand, legalName, legalForm, capital, director, address, city,
 * country, rc, ice, taxId, patente, cndp, phone, email, host, site, fee,
 * freeFrom, maxQty, refs, aisles, founded, years, updated.
 *
 * Section ids must be identical in both languages (they are used as anchors).
 */
import type { Lang } from "./i18n";

export type FieldKey =
  | "legalName"
  | "legalForm"
  | "capital"
  | "address"
  | "rc"
  | "ice"
  | "taxId"
  | "patente"
  | "phone"
  | "email"
  | "director"
  | "host"
  | "cndp";

export type Block =
  | { kind: "p"; text: string }
  | { kind: "list"; items: string[]; ordered?: boolean }
  | { kind: "note"; text: string; tone?: "info" | "warn" }
  | { kind: "fields"; keys: FieldKey[] };

export type DocSection = { id: string; title: string; blocks: Block[] };
export type InfoDoc = { intro: string; sections: DocSection[] };
export type DocKey = "legal" | "terms" | "privacy" | "returns";
export type FaqItem = { id: string; q: string; a: Block[] };
export type FaqGroup = { id: string; title: string; items: FaqItem[] };
export type AboutContent = {
  kicker: string;
  title: string;
  lede: string;
  storyKicker: string;
  storyTitle: string;
  story: string[];
  valuesKicker: string;
  valuesTitle: string;
  values: { title: string; text: string }[];
  serviceKicker: string;
  serviceTitle: string;
  services: { title: string; text: string }[];
  ctaTitle: string;
  ctaText: string;
};

/* ---------- block helpers ---------- */
const p = (text: string): Block => ({ kind: "p", text });
const ul = (items: string[]): Block => ({ kind: "list", items });
const ol = (items: string[]): Block => ({ kind: "list", items, ordered: true });
const note = (text: string, tone: "info" | "warn" = "info"): Block => ({ kind: "note", text, tone });
const fields = (keys: FieldKey[]): Block => ({ kind: "fields", keys });

/* ---------- labels for company identifiers ---------- */
export const FIELD_LABELS: Record<Lang, Record<FieldKey, string>> = {
  fr: {
    legalName: "Raison sociale",
    legalForm: "Forme juridique",
    capital: "Capital social",
    address: "Siège social",
    rc: "Registre de commerce",
    ice: "ICE",
    taxId: "Identifiant fiscal (IF)",
    patente: "Taxe professionnelle",
    phone: "Téléphone",
    email: "E-mail",
    director: "Directeur de la publication",
    host: "Hébergeur",
    cndp: "Déclaration CNDP",
  },
  ar: {
    legalName: "التسمية التجارية",
    legalForm: "الشكل القانوني",
    capital: "رأس المال",
    address: "المقر الاجتماعي",
    rc: "السجل التجاري",
    ice: "التعريف الموحد للمقاولة (ICE)",
    taxId: "التعريف الضريبي (IF)",
    patente: "الرسم المهني",
    phone: "الهاتف",
    email: "البريد الإلكتروني",
    director: "مدير النشر",
    host: "المستضيف",
    cndp: "تصريح اللجنة الوطنية (CNDP)",
  },
};

/* ======================================================================
   Legal documents
   ====================================================================== */
const legalFr: InfoDoc = {
  intro:
    "Conformément à la législation marocaine en vigueur, vous trouverez ci-dessous les informations relatives à l’éditeur et à l’hébergeur du site {site}.",
  sections: [
    {
      id: "editeur",
      title: "Éditeur du site",
      blocks: [
        p("Le site {site} est édité par :"),
        fields(["legalName", "legalForm", "capital", "address", "rc", "ice", "taxId", "patente", "phone", "email"]),
      ],
    },
    {
      id: "publication",
      title: "Directeur de la publication",
      blocks: [fields(["director"]), p("Le directeur de la publication est le représentant légal de {brand}.")],
    },
    {
      id: "hebergement",
      title: "Hébergement",
      blocks: [
        p("Le site est hébergé par :"),
        fields(["host"]),
        p(
          "Les données de commande (coordonnées et contenu du panier) sont traitées par le service de commande de {brand}. Voir la [politique de confidentialité](privacy).",
        ),
      ],
    },
    {
      id: "propriete",
      title: "Propriété intellectuelle",
      blocks: [
        p(
          "La marque {brand}, son logo, la charte graphique, les textes et la présentation du catalogue sont la propriété de {brand} ou utilisés avec autorisation. Toute reproduction, représentation ou extraction, totale ou partielle, sans autorisation écrite préalable est interdite (loi n° 2-00 relative aux droits d’auteur et droits voisins).",
        ),
        p(
          "Les noms et marques des produits cités appartiennent à leurs fabricants respectifs et servent uniquement à identifier les articles vendus.",
        ),
      ],
    },
    {
      id: "catalogue",
      title: "Informations du catalogue",
      blocks: [
        p(
          "Nous apportons le plus grand soin aux désignations, prix et disponibilités. Les photos et visuels sont non contractuels. Le stock affiché est indicatif et vérifié au moment de la commande ; une erreur manifeste de prix ou de désignation ne saurait engager {brand}.",
        ),
      ],
    },
    {
      id: "responsabilite",
      title: "Responsabilité",
      blocks: [
        p(
          "{brand} s’efforce d’assurer l’accès au site en continu, sans pouvoir le garantir : des interruptions peuvent survenir pour maintenance ou pour des raisons techniques. {brand} ne saurait être tenue responsable des dommages résultant de l’utilisation de sites tiers vers lesquels le site renvoie (WhatsApp, Google Maps…).",
        ),
      ],
    },
    {
      id: "donnees",
      title: "Données personnelles",
      blocks: [
        p(
          "Le traitement des données collectées sur le site (commande, suivi, contact) est décrit dans notre [politique de confidentialité](privacy), établie conformément à la loi n° 09-08. Déclaration CNDP : {cndp}.",
        ),
      ],
    },
    {
      id: "droit",
      title: "Droit applicable",
      blocks: [
        p(
          "Le présent site est régi par le droit marocain. À défaut de solution amiable, tout litige relève des tribunaux compétents de {city}, sous réserve des règles protectrices du consommateur prévues par la loi n° 31-08.",
        ),
      ],
    },
    {
      id: "contact",
      title: "Nous contacter",
      blocks: [p("Pour toute question concernant le site : {phone} · {email}, ou via la [page contact](contact).")],
    },
  ],
};

const legalAr: InfoDoc = {
  intro:
    "طبقاً للتشريع المغربي الجاري به العمل، تجدون أدناه المعلومات المتعلقة بناشر الموقع {site} وبمستضيفه.",
  sections: [
    {
      id: "editeur",
      title: "ناشر الموقع",
      blocks: [
        p("يُنشر الموقع {site} من طرف:"),
        fields(["legalName", "legalForm", "capital", "address", "rc", "ice", "taxId", "patente", "phone", "email"]),
      ],
    },
    {
      id: "publication",
      title: "مدير النشر",
      blocks: [fields(["director"]), p("مدير النشر هو الممثل القانوني لـ{brand}.")],
    },
    {
      id: "hebergement",
      title: "الاستضافة",
      blocks: [
        p("يستضيف الموقعَ:"),
        fields(["host"]),
        p(
          "تُعالَج معطيات الطلبات (معلومات الاتصال ومحتوى السلة) من طرف خدمة الطلبات التابعة لـ{brand}. اطلع على [سياسة الخصوصية](privacy).",
        ),
      ],
    },
    {
      id: "propriete",
      title: "الملكية الفكرية",
      blocks: [
        p(
          "علامة {brand} وشعارها وهويتها البصرية ونصوصها وطريقة عرض الكتالوج ملك لـ{brand} أو مستعملة بترخيص. يُمنع كل استنساخ أو عرض أو استخراج، كلي أو جزئي، دون إذن كتابي مسبق (القانون رقم 2.00 المتعلق بحقوق المؤلف والحقوق المجاورة).",
        ),
        p("أسماء المنتجات وعلاماتها التجارية ملك لمصنّعيها، وتُذكر فقط لتعريف السلع المعروضة للبيع."),
      ],
    },
    {
      id: "catalogue",
      title: "معلومات الكتالوج",
      blocks: [
        p(
          "نحرص كل الحرص على دقة التسميات والأسعار والتوفر. الصور غير تعاقدية. المخزون المعروض إرشادي ويُتحقق منه عند الطلب، ولا يُلزم أي خطأ واضح في السعر أو التسمية {brand}.",
        ),
      ],
    },
    {
      id: "responsabilite",
      title: "المسؤولية",
      blocks: [
        p(
          "تسعى {brand} إلى ضمان الولوج إلى الموقع بشكل متواصل دون أن تضمنه: قد تحدث انقطاعات للصيانة أو لأسباب تقنية. ولا تتحمل {brand} مسؤولية الأضرار الناتجة عن استعمال مواقع خارجية يحيل إليها الموقع (واتساب، Google Maps…).",
        ),
      ],
    },
    {
      id: "donnees",
      title: "المعطيات الشخصية",
      blocks: [
        p(
          "تُوصف معالجة المعطيات المجمّعة على الموقع (الطلب، التتبع، الاتصال) في [سياسة الخصوصية](privacy) المعدّة طبقاً للقانون رقم 09.08. رقم التصريح لدى اللجنة الوطنية: {cndp}.",
        ),
      ],
    },
    {
      id: "droit",
      title: "القانون المطبق",
      blocks: [
        p(
          "يخضع هذا الموقع للقانون المغربي. وفي غياب حل ودي، يرجع كل نزاع إلى المحاكم المختصة بـ{city}، مع مراعاة القواعد الحمائية للمستهلك المنصوص عليها في القانون رقم 31.08.",
        ),
      ],
    },
    {
      id: "contact",
      title: "اتصل بنا",
      blocks: [p("لأي سؤال حول الموقع: {phone} · {email}، أو عبر [صفحة الاتصال](contact).")],
    },
  ],
};

const termsFr: InfoDoc = {
  intro:
    "Les présentes conditions générales de vente (CGV) s’appliquent à toute commande passée sur le site de {brand}, livrée ou retirée en magasin. Elles complètent les dispositions de la loi n° 31-08 édictant des mesures de protection du consommateur.",
  sections: [
    {
      id: "objet",
      title: "Objet et acceptation",
      blocks: [
        p(
          "Les CGV encadrent la vente à distance des produits du catalogue par {legalName} ({brand}), {address}, {city}. Elles sont accessibles à tout moment depuis le pied de page et sont acceptées lors de la confirmation de la commande. Les CGV applicables sont celles en vigueur à la date de la commande.",
        ),
      ],
    },
    {
      id: "produits",
      title: "Produits",
      blocks: [
        p(
          "Les produits proposés sont ceux du catalogue, dans la limite des stocks disponibles. Chaque fiche indique la désignation, la référence, le prix, l’unité de vente et la disponibilité. Les photos sont non contractuelles.",
        ),
        p(
          "La quantité est limitée à {maxQty} unités par article et par commande. Pour des quantités de chantier, demandez un devis via la [page contact](contact).",
        ),
      ],
    },
    {
      id: "prix",
      title: "Prix",
      blocks: [
        p(
          "Les prix sont indiqués en dirhams marocains (DH), toutes taxes comprises. Les frais de livraison sont affichés séparément avant la confirmation : {fee} pour une livraison au Maroc, offerte dès {freeFrom} d’achats. Le retrait en magasin est gratuit.",
        ),
        p(
          "Le prix facturé est celui affiché et confirmé au moment de la commande. Lors de la validation, prix et stock sont recalculés par notre serveur : si un montant a changé, le nouveau total vous est présenté et doit être confirmé avant tout enregistrement.",
        ),
      ],
    },
    {
      id: "commande",
      title: "Commande",
      blocks: [
        ol([
          "Ajoutez les produits au panier et vérifiez les quantités et le total.",
          "Renseignez vos coordonnées et choisissez la livraison ou le retrait en magasin.",
          "Vérifiez le récapitulatif, puis cliquez sur « Confirmer ma commande ».",
          "Un numéro de commande s’affiche : conservez-le pour [suivre votre commande](orders).",
        ]),
        p(
          "La commande est enregistrée « en attente » et les articles sont réservés. Notre équipe vous appelle au numéro indiqué pour la confirmer. {brand} peut annuler, sans frais pour le client, une commande injoignable, manifestement erronée ou anormale (quantités, coordonnées fictives).",
        ),
      ],
    },
    {
      id: "paiement",
      title: "Paiement",
      blocks: [
        p(
          "Le paiement s’effectue **à la réception** : en espèces au livreur, ou au comptoir lors du retrait. Aucun paiement n’est demandé en ligne et aucune donnée bancaire n’est collectée sur le site.",
        ),
        note("Préparez si possible l’appoint : le livreur ne dispose pas toujours de monnaie."),
      ],
    },
    {
      id: "livraison",
      title: "Livraison",
      blocks: [
        p(
          "Nous livrons partout au Maroc, à l’adresse indiquée lors de la commande. Le délai vous est communiqué lors de l’appel de confirmation ; il dépend de la ville et de la disponibilité des articles et reste indicatif.",
        ),
        p(
          "À la réception, vérifiez l’état et le contenu du colis en présence du livreur. En cas de colis endommagé ou incomplet, émettez des réserves précises et prévenez-nous sous 48 heures (voir [Retours & garantie](returns)).",
        ),
        p("En cas d’absences répétées ou de refus non motivé du colis, la commande peut être annulée."),
      ],
    },
    {
      id: "retrait",
      title: "Retrait en magasin",
      blocks: [
        p(
          "Le retrait est gratuit, à notre comptoir de {city}. Présentez-vous avec votre numéro de commande une fois celle-ci confirmée par notre équipe. Une commande non retirée dans les 7 jours suivant la confirmation peut être remise en rayon.",
        ),
      ],
    },
    {
      id: "retractation",
      title: "Droit de rétractation",
      blocks: [
        p(
          "Conformément à l’article 36 de la loi n° 31-08, vous disposez de **7 jours** à compter de la réception pour vous rétracter, sans justification ni pénalité, à l’exception des frais de retour. Conditions et exclusions : voir [Retours & garantie](returns).",
        ),
      ],
    },
    {
      id: "garanties",
      title: "Garanties",
      blocks: [
        p(
          "Les produits bénéficient de la garantie légale des défauts de la chose vendue (articles 549 et suivants du Dahir des obligations et contrats) et, le cas échéant, de la garantie commerciale du fabricant. Voir [Retours & garantie](returns).",
        ),
      ],
    },
    {
      id: "responsabilite",
      title: "Responsabilité",
      blocks: [
        p(
          "Les produits doivent être utilisés conformément à leur notice et aux règles de l’art. {brand} ne saurait être tenue responsable d’un dommage résultant d’une mauvaise installation, d’un usage non conforme, ou de travaux réalisés sans professionnel lorsque celui-ci est requis (électricité, gaz, structure).",
        ),
      ],
    },
    {
      id: "donnees",
      title: "Données personnelles",
      blocks: [
        p(
          "Les informations demandées lors de la commande sont nécessaires à son traitement. Elles sont traitées conformément à la loi n° 09-08 : voir la [politique de confidentialité](privacy).",
        ),
      ],
    },
    {
      id: "litiges",
      title: "Réclamations et litiges",
      blocks: [
        p(
          "Toute réclamation peut être adressée à notre service client : {phone} · {email}, ou via la [page contact](contact). Nous nous engageons à rechercher une solution amiable.",
        ),
        p(
          "Les présentes CGV sont soumises au droit marocain. À défaut d’accord amiable, le litige est porté devant les juridictions compétentes ; le consommateur conserve la faculté de saisir le tribunal de son domicile, conformément à la loi n° 31-08.",
        ),
      ],
    },
  ],
};

const termsAr: InfoDoc = {
  intro:
    "تسري هذه الشروط العامة للبيع على كل طلب يتم عبر موقع {brand}، سواء تم توصيله أو استلامه من المتجر، وهي مكمّلة لمقتضيات القانون رقم 31.08 القاضي بتحديد تدابير لحماية المستهلك.",
  sections: [
    {
      id: "objet",
      title: "الموضوع والقبول",
      blocks: [
        p(
          "تؤطر هذه الشروط البيع عن بعد لمنتجات الكتالوج من طرف {legalName} ({brand})، {address}، {city}. وهي متاحة في أي وقت من أسفل الصفحة، ويتم قبولها عند تأكيد الطلب. والشروط المطبقة هي السارية بتاريخ الطلب.",
        ),
      ],
    },
    {
      id: "produits",
      title: "المنتجات",
      blocks: [
        p(
          "المنتجات المعروضة هي منتجات الكتالوج في حدود المخزون المتوفر. تتضمن كل بطاقة التسمية والمرجع والسعر ووحدة البيع والتوفر. الصور غير تعاقدية.",
        ),
        p("الكمية محدودة في {maxQty} وحدة لكل منتج في الطلب الواحد. للكميات الكبيرة، اطلب عرض سعر عبر [صفحة الاتصال](contact)."),
      ],
    },
    {
      id: "prix",
      title: "الأسعار",
      blocks: [
        p(
          "الأسعار معروضة بالدرهم المغربي، شاملة لجميع الرسوم. تُعرض مصاريف التوصيل بشكل منفصل قبل التأكيد: {fee} للتوصيل داخل المغرب، ومجاناً ابتداءً من {freeFrom} من المشتريات. الاستلام من المتجر مجاني.",
        ),
        p(
          "السعر المفوتر هو المعروض والمؤكَّد لحظة الطلب. عند التأكيد يعيد خادمنا حساب الأسعار والمخزون: إذا تغيّر أي مبلغ، يُعرض عليك المجموع الجديد ويجب تأكيده قبل تسجيل الطلب.",
        ),
      ],
    },
    {
      id: "commande",
      title: "الطلب",
      blocks: [
        ol([
          "أضف المنتجات إلى السلة وتحقق من الكميات والمجموع.",
          "أدخل معلوماتك واختر التوصيل أو الاستلام من المتجر.",
          "راجع الملخص ثم انقر على «تأكيد الطلب».",
          "يظهر رقم الطلب: احتفظ به لـ[تتبع طلبك](orders).",
        ]),
        p(
          "يُسجَّل الطلب «في الانتظار» وتُحجز المنتجات. يتصل بك فريقنا على الرقم المُدخل لتأكيده. ويحق لـ{brand} إلغاء أي طلب، دون مصاريف على الزبون، إذا تعذّر الاتصال به أو كان خاطئاً بشكل واضح أو غير عادي (كميات، معلومات وهمية).",
        ),
      ],
    },
    {
      id: "paiement",
      title: "الأداء",
      blocks: [
        p(
          "يتم الأداء **عند الاستلام**: نقداً لعامل التوصيل، أو في المتجر عند الاستلام. لا يُطلب أي أداء عبر الإنترنت ولا تُجمع أي معطيات بنكية على الموقع.",
        ),
        note("يُستحسن تحضير المبلغ المضبوط: لا يتوفر عامل التوصيل دائماً على الصرف."),
      ],
    },
    {
      id: "livraison",
      title: "التوصيل",
      blocks: [
        p(
          "نوصل إلى جميع أنحاء المغرب، إلى العنوان المُدخل عند الطلب. يُبلَّغ إليك أجل التوصيل خلال مكالمة التأكيد، ويختلف حسب المدينة وتوفر المنتجات ويبقى إرشادياً.",
        ),
        p(
          "عند الاستلام، تحقق من حالة الطرد ومحتواه بحضور عامل التوصيل. إذا كان الطرد متضرراً أو ناقصاً، سجّل تحفظات دقيقة وأخبرنا خلال 48 ساعة (انظر [الإرجاع والضمان](returns)).",
        ),
        p("في حالة الغياب المتكرر أو رفض الطرد دون مبرر، يمكن إلغاء الطلب."),
      ],
    },
    {
      id: "retrait",
      title: "الاستلام من المتجر",
      blocks: [
        p(
          "الاستلام مجاني من متجرنا بـ{city}. احضر برقم الطلب بعد أن يؤكده فريقنا. ويمكن إعادة المنتجات إلى الرفوف إذا لم يُستلم الطلب خلال 7 أيام من تأكيده.",
        ),
      ],
    },
    {
      id: "retractation",
      title: "حق التراجع",
      blocks: [
        p(
          "طبقاً للمادة 36 من القانون رقم 31.08، لك أجل **7 أيام** ابتداءً من الاستلام لممارسة حق التراجع دون تبرير ولا غرامة، باستثناء مصاريف الإرجاع. الشروط والاستثناءات في صفحة [الإرجاع والضمان](returns).",
        ),
      ],
    },
    {
      id: "garanties",
      title: "الضمانات",
      blocks: [
        p(
          "تستفيد المنتجات من الضمان القانوني لعيوب الشيء المبيع (الفصول 549 وما يليها من ظهير الالتزامات والعقود)، وعند الاقتضاء من الضمان التجاري للمصنّع. انظر [الإرجاع والضمان](returns).",
        ),
      ],
    },
    {
      id: "responsabilite",
      title: "المسؤولية",
      blocks: [
        p(
          "يجب استعمال المنتجات وفق دليل استعمالها وقواعد المهنة. ولا تتحمل {brand} مسؤولية الأضرار الناتجة عن تركيب خاطئ أو استعمال غير مطابق، أو عن أشغال أُنجزت دون مهني حين يكون تدخله ضرورياً (الكهرباء، الغاز، البناء).",
        ),
      ],
    },
    {
      id: "donnees",
      title: "المعطيات الشخصية",
      blocks: [
        p("المعلومات المطلوبة عند الطلب ضرورية لمعالجته، وتُعالج طبقاً للقانون رقم 09.08: اطلع على [سياسة الخصوصية](privacy)."),
      ],
    },
    {
      id: "litiges",
      title: "الشكايات والنزاعات",
      blocks: [
        p(
          "يمكن توجيه أي شكاية إلى خدمة الزبناء: {phone} · {email}، أو عبر [صفحة الاتصال](contact). ونلتزم بالبحث عن حل ودي.",
        ),
        p(
          "تخضع هذه الشروط للقانون المغربي. وفي غياب اتفاق ودي، يُرفع النزاع إلى المحاكم المختصة، مع احتفاظ المستهلك بحق اللجوء إلى محكمة موطنه طبقاً للقانون رقم 31.08.",
        ),
      ],
    },
  ],
};

const privacyFr: InfoDoc = {
  intro:
    "{brand} attache une grande importance à la protection de vos données. Cette politique explique quelles données nous collectons, pourquoi, et comment exercer vos droits, conformément à la loi n° 09-08 relative à la protection des personnes physiques à l’égard du traitement des données à caractère personnel.",
  sections: [
    {
      id: "responsable",
      title: "Responsable du traitement",
      blocks: [
        fields(["legalName", "address", "email", "phone", "cndp"]),
        p(
          "Le traitement a fait l’objet d’une déclaration auprès de la Commission nationale de contrôle de la protection des données à caractère personnel (CNDP), sous le numéro indiqué ci-dessus.",
        ),
      ],
    },
    {
      id: "donnees",
      title: "Données collectées",
      blocks: [
        ul([
          "**Commande** : nom complet, téléphone, e-mail (facultatif), ville et adresse de livraison, note libre, articles et montants.",
          "**Suivi** : numéro de commande et téléphone saisis pour la recherche.",
          "**Contact** : le formulaire prépare un message que vous envoyez vous-même par WhatsApp ou e-mail ; rien n’est enregistré par notre site.",
          "**Données techniques** : journaux du serveur (adresse IP, date, page demandée), conservés pour la sécurité.",
        ]),
        p("Nous ne collectons aucune donnée bancaire ni aucune donnée sensible au sens de la loi."),
      ],
    },
    {
      id: "finalites",
      title: "Finalités",
      blocks: [
        ul([
          "Traiter, confirmer, préparer et livrer vos commandes.",
          "Vous contacter au sujet de votre commande (appel, SMS ou WhatsApp).",
          "Répondre à vos demandes et réclamations.",
          "Respecter nos obligations légales, comptables et fiscales.",
          "Prévenir la fraude et sécuriser le service.",
        ]),
        p("Vos données ne sont jamais vendues, ni utilisées à des fins publicitaires sans votre consentement préalable."),
      ],
    },
    {
      id: "destinataires",
      title: "Destinataires",
      blocks: [
        p(
          "Vos données sont accessibles uniquement au personnel habilité de {brand} et, pour la livraison, au transporteur chargé de votre colis (nom, téléphone, adresse). Notre hébergeur et nos prestataires techniques n’y accèdent que pour assurer le fonctionnement du service.",
        ),
        p(
          "Certains prestataires (hébergement, WhatsApp, Google Maps) peuvent traiter des données hors du Maroc ; ces transferts sont encadrés conformément aux articles 43 et 44 de la loi n° 09-08.",
        ),
      ],
    },
    {
      id: "conservation",
      title: "Durée de conservation",
      blocks: [
        ul([
          "Données de commande : le temps de gérer la commande et la garantie, puis archivées pendant la durée légale de conservation des pièces comptables (10 ans).",
          "Réservations de stock non confirmées : libérées automatiquement à leur expiration.",
          "Journaux techniques : 12 mois au maximum.",
        ]),
      ],
    },
    {
      id: "navigateur",
      title: "Stockage dans votre navigateur",
      blocks: [
        p(
          "Le site n’utilise ni cookies publicitaires ni mesure d’audience. Il enregistre uniquement dans le stockage local de votre navigateur :",
        ),
        ul([
          "votre langue (français ou arabe) ;",
          "votre panier ;",
          "les numéros de vos 10 dernières commandes, pour les retrouver facilement ;",
          "les produits récemment consultés.",
        ]),
        p("Ces informations restent sur votre appareil ; vous pouvez les effacer à tout moment depuis les réglages de votre navigateur."),
        note("La carte Google Maps de la [page contact](contact) ne se charge qu’après votre clic : avant cela, aucune donnée n’est transmise à Google."),
      ],
    },
    {
      id: "securite",
      title: "Sécurité",
      blocks: [
        p(
          "Les échanges avec le site sont chiffrés (HTTPS). Les prix et stocks sont recalculés côté serveur, l’accès aux commandes est réservé au personnel habilité, et le suivi en ligne exige à la fois le numéro de commande et le téléphone utilisé.",
        ),
      ],
    },
    {
      id: "droits",
      title: "Vos droits",
      blocks: [
        p(
          "Conformément aux articles 7 à 9 de la loi n° 09-08, vous disposez d’un droit d’accès, de rectification et d’opposition, pour des motifs légitimes, au traitement de vos données, ainsi que du droit de refuser toute prospection.",
        ),
        p(
          "Pour les exercer, écrivez-nous à {email} ou appelez le {phone}, en précisant votre nom et, si possible, votre numéro de commande.",
        ),
        p("Vous pouvez également adresser une réclamation à la CNDP (www.cndp.ma)."),
      ],
    },
    {
      id: "modifications",
      title: "Modifications",
      blocks: [
        p(
          "Cette politique peut être mise à jour, notamment en cas d’évolution du service ou de la réglementation. La date de dernière mise à jour figure en haut de page.",
        ),
      ],
    },
  ],
};

const privacyAr: InfoDoc = {
  intro:
    "تولي {brand} أهمية كبرى لحماية معطياتك. توضح هذه السياسة المعطيات التي نجمعها ولماذا، وكيف تمارس حقوقك، طبقاً للقانون رقم 09.08 المتعلق بحماية الأشخاص الذاتيين تجاه معالجة المعطيات ذات الطابع الشخصي.",
  sections: [
    {
      id: "responsable",
      title: "المسؤول عن المعالجة",
      blocks: [
        fields(["legalName", "address", "email", "phone", "cndp"]),
        p(
          "تم التصريح بهذه المعالجة لدى اللجنة الوطنية لمراقبة حماية المعطيات ذات الطابع الشخصي (CNDP) تحت الرقم المبين أعلاه.",
        ),
      ],
    },
    {
      id: "donnees",
      title: "المعطيات المجمّعة",
      blocks: [
        ul([
          "**الطلب**: الاسم الكامل، الهاتف، البريد الإلكتروني (اختياري)، المدينة وعنوان التوصيل، الملاحظة، المنتجات والمبالغ.",
          "**التتبع**: رقم الطلب والهاتف المُدخلان للبحث.",
          "**الاتصال**: يُعدّ النموذج رسالة ترسلها بنفسك عبر واتساب أو البريد الإلكتروني، ولا يُحفظ أي شيء على موقعنا.",
          "**معطيات تقنية**: سجلات الخادم (عنوان IP، التاريخ، الصفحة المطلوبة) تُحفظ لأغراض الأمان.",
        ]),
        p("لا نجمع أي معطيات بنكية ولا أي معطيات حساسة بمفهوم القانون."),
      ],
    },
    {
      id: "finalites",
      title: "الغايات",
      blocks: [
        ul([
          "معالجة طلباتك وتأكيدها وتحضيرها وتوصيلها.",
          "التواصل معك بخصوص طلبك (مكالمة، رسالة قصيرة أو واتساب).",
          "الرد على طلباتك وشكاياتك.",
          "الوفاء بالتزاماتنا القانونية والمحاسبية والضريبية.",
          "الوقاية من الاحتيال وتأمين الخدمة.",
        ]),
        p("لا تُباع معطياتك أبداً، ولا تُستعمل لأغراض إشهارية دون موافقتك المسبقة."),
      ],
    },
    {
      id: "destinataires",
      title: "المرسَل إليهم",
      blocks: [
        p(
          "لا يطّلع على معطياتك إلا المستخدمون المؤهلون لدى {brand}، وكذا شركة النقل المكلفة بطردك فيما يخص التوصيل (الاسم، الهاتف، العنوان). ولا يصل إليها المستضيف ومقدمو الخدمات التقنية إلا لضمان اشتغال الخدمة.",
        ),
        p(
          "قد يعالج بعض مقدمي الخدمات (الاستضافة، واتساب، Google Maps) معطيات خارج المغرب، ويتم تأطير هذا النقل طبقاً للمادتين 43 و44 من القانون رقم 09.08.",
        ),
      ],
    },
    {
      id: "conservation",
      title: "مدة الحفظ",
      blocks: [
        ul([
          "معطيات الطلب: طيلة مدة تدبير الطلب والضمان، ثم تُؤرشف خلال المدة القانونية لحفظ الوثائق المحاسبية (10 سنوات).",
          "حجوزات المخزون غير المؤكدة: تُحرَّر تلقائياً عند انتهاء صلاحيتها.",
          "السجلات التقنية: 12 شهراً كحد أقصى.",
        ]),
      ],
    },
    {
      id: "navigateur",
      title: "التخزين في متصفحك",
      blocks: [
        p("لا يستعمل الموقع ملفات تعريف إشهارية ولا أدوات قياس الجمهور، ويحفظ فقط في التخزين المحلي لمتصفحك:"),
        ul(["لغتك (الفرنسية أو العربية)؛", "سلة مشترياتك؛", "أرقام آخر 10 طلبات لتجدها بسهولة؛", "المنتجات التي اطلعت عليها مؤخراً."]),
        p("تبقى هذه المعلومات على جهازك، ويمكنك حذفها في أي وقت من إعدادات المتصفح."),
        note("لا تُحمَّل خريطة Google Maps في [صفحة الاتصال](contact) إلا بعد نقرك، وقبل ذلك لا تُرسل أي معطيات إلى Google."),
      ],
    },
    {
      id: "securite",
      title: "الأمان",
      blocks: [
        p(
          "الاتصالات مع الموقع مشفّرة (HTTPS). تُعاد حسابات الأسعار والمخزون على الخادم، ويقتصر الولوج إلى الطلبات على المستخدمين المؤهلين، ويتطلب التتبع عبر الإنترنت رقم الطلب والهاتف المستعمل معاً.",
        ),
      ],
    },
    {
      id: "droits",
      title: "حقوقك",
      blocks: [
        p(
          "طبقاً للمواد من 7 إلى 9 من القانون رقم 09.08، لك الحق في الولوج إلى معطياتك وتصحيحها والتعرض لمعالجتها لأسباب مشروعة، وكذا رفض أي استقطاب تجاري.",
        ),
        p("لممارسة هذه الحقوق، راسلنا على {email} أو اتصل بالرقم {phone}، مع ذكر اسمك ورقم طلبك إن أمكن."),
        p("يمكنك أيضاً تقديم شكاية إلى اللجنة الوطنية (www.cndp.ma)."),
      ],
    },
    {
      id: "modifications",
      title: "التعديلات",
      blocks: [p("قد يتم تحيين هذه السياسة، خاصة عند تطور الخدمة أو القوانين. ويظهر تاريخ آخر تحديث أعلى الصفحة.")],
    },
  ],
};

const returnsFr: InfoDoc = {
  intro:
    "Un produit ne convient pas, est arrivé abîmé ou présente un défaut ? Voici comment fonctionnent les retours, les échanges et les garanties chez {brand}.",
  sections: [
    {
      id: "retractation",
      title: "Rétractation sous 7 jours",
      blocks: [
        p(
          "Vous disposez de **7 jours** à compter de la réception (ou du retrait) pour renoncer à votre achat, sans justification ni pénalité (article 36 de la loi n° 31-08). Seuls les frais de retour restent à votre charge.",
        ),
        ol([
          "Contactez-nous dans ce délai avec votre numéro de commande (téléphone, WhatsApp ou [page contact](contact)).",
          "Rapportez le produit à notre comptoir de {city}, ou renvoyez-le selon les instructions communiquées.",
          "Après contrôle, nous vous remboursons au plus tard dans les 15 jours suivant l’exercice de votre droit.",
        ]),
      ],
    },
    {
      id: "conditions",
      title: "Conditions de retour",
      blocks: [
        ul([
          "Produit complet, non utilisé, non monté et non installé.",
          "Dans son emballage d’origine, avec notices et accessoires.",
          "Accompagné du numéro de commande ou du bon de livraison.",
        ]),
      ],
    },
    {
      id: "exclusions-retour",
      title: "Produits non repris",
      blocks: [
        p("Pour des raisons d’hygiène, de sécurité ou parce qu’ils sont préparés pour vous, certains produits ne sont pas repris, sauf défaut :"),
        ul([
          "produits coupés ou préparés à la demande (câble, tuyau ou chaîne au mètre, teintes de peinture réalisées en magasin) ;",
          "produits entamés ou dont l’emballage scellé a été ouvert (colles, mastics, silicones, produits chimiques) ;",
          "produits installés, montés ou utilisés.",
        ]),
      ],
    },
    {
      id: "colis",
      title: "Colis abîmé ou erreur de livraison",
      blocks: [
        p(
          "Vérifiez votre colis devant le livreur. S’il est endommagé ou incomplet, notez des réserves précises ou refusez-le, puis prévenez-nous sous **48 heures** avec des photos.",
        ),
        p(
          "Une erreur de notre part (article manquant, mauvaise référence) est corrigée sans frais pour vous : échange, envoi de l’article manquant ou remboursement.",
        ),
      ],
    },
    {
      id: "garantie-legale",
      title: "Garantie légale",
      blocks: [
        p(
          "Tous nos produits bénéficient de la garantie légale contre les défauts de la chose vendue (articles 549 et suivants du Dahir des obligations et contrats, et loi n° 31-08). Si un défaut rend le produit impropre à son usage, nous procédons, selon le cas, à sa réparation, à son remplacement ou à son remboursement.",
        ),
        note("Signalez un défaut dès sa découverte : la loi enferme l’action en garantie dans des délais courts.", "warn"),
      ],
    },
    {
      id: "garantie-fabricant",
      title: "Garantie fabricant",
      blocks: [
        p(
          "De nombreux outils et appareils (électroportatif, électricité, plomberie) bénéficient en plus d’une garantie commerciale du fabricant, dont la durée figure sur l’emballage ou la notice. Conservez votre numéro de commande : il sert de preuve d’achat. Nous nous chargeons des démarches auprès du fabricant.",
        ),
      ],
    },
    {
      id: "exclusions-garantie",
      title: "Exclusions de garantie",
      blocks: [
        ul([
          "usure normale (lames, forets, disques, consommables) ;",
          "mauvaise installation ou usage non conforme à la notice ;",
          "choc, chute, surtension, humidité ou intervention d’un tiers non qualifié.",
        ]),
      ],
    },
    {
      id: "remboursement",
      title: "Remboursements et échanges",
      blocks: [
        p(
          "Le remboursement porte sur le prix des produits retournés et, en cas de rétractation sur l’ensemble de la commande ou d’erreur de notre part, sur les frais de livraison initiaux. Il est effectué en espèces au comptoir ou par virement. Vous pouvez aussi choisir un échange ou un avoir.",
        ),
      ],
    },
  ],
};

const returnsAr: InfoDoc = {
  intro: "منتج لا يناسبك، أو وصل متضرراً، أو به عيب؟ إليك كيف يتم الإرجاع والاستبدال والضمان لدى {brand}.",
  sections: [
    {
      id: "retractation",
      title: "التراجع خلال 7 أيام",
      blocks: [
        p(
          "لك أجل **7 أيام** ابتداءً من الاستلام للتراجع عن الشراء دون تبرير ولا غرامة (المادة 36 من القانون رقم 31.08)، وتبقى مصاريف الإرجاع وحدها على عاتقك.",
        ),
        ol([
          "اتصل بنا داخل هذا الأجل مع رقم طلبك (الهاتف، واتساب أو [صفحة الاتصال](contact)).",
          "أرجع المنتج إلى متجرنا بـ{city}، أو أرسله وفق التعليمات المقدمة لك.",
          "بعد المراقبة، نرد لك المبلغ في أجل أقصاه 15 يوماً من ممارسة حقك.",
        ]),
      ],
    },
    {
      id: "conditions",
      title: "شروط الإرجاع",
      blocks: [
        ul([
          "منتج كامل، غير مستعمل، غير مُركّب وغير مُثبّت.",
          "في غلافه الأصلي مع دليل الاستعمال والملحقات.",
          "مرفق برقم الطلب أو بوصل التسليم.",
        ]),
      ],
    },
    {
      id: "exclusions-retour",
      title: "منتجات لا تُسترجع",
      blocks: [
        p("لأسباب صحية أو أمنية، أو لأنها حُضّرت خصيصاً لك، لا تُسترجع بعض المنتجات إلا في حالة وجود عيب:"),
        ul([
          "المنتجات المقطوعة أو المحضّرة حسب الطلب (كابل أو أنبوب أو سلسلة بالمتر، ألوان الصباغة المحضّرة في المتجر)؛",
          "المنتجات المفتوحة أو التي فُتح غلافها المختوم (الغراء، المعاجين، السيليكون، المواد الكيميائية)؛",
          "المنتجات المثبّتة أو المركّبة أو المستعملة.",
        ]),
      ],
    },
    {
      id: "colis",
      title: "طرد متضرر أو خطأ في التوصيل",
      blocks: [
        p("تحقق من طردك أمام عامل التوصيل. إذا كان متضرراً أو ناقصاً، سجّل تحفظات دقيقة أو ارفضه، ثم أخبرنا خلال **48 ساعة** مع صور."),
        p("أي خطأ من جهتنا (منتج ناقص، مرجع خاطئ) يُصحَّح دون مصاريف عليك: استبدال، أو إرسال المنتج الناقص، أو استرجاع المبلغ."),
      ],
    },
    {
      id: "garantie-legale",
      title: "الضمان القانوني",
      blocks: [
        p(
          "تستفيد جميع منتجاتنا من الضمان القانوني لعيوب الشيء المبيع (الفصول 549 وما يليها من ظهير الالتزامات والعقود، والقانون رقم 31.08). وإذا جعل العيب المنتج غير صالح للاستعمال، نقوم حسب الحالة بإصلاحه أو استبداله أو رد ثمنه.",
        ),
        note("أبلغنا بالعيب فور اكتشافه: يحدد القانون آجالاً قصيرة لدعوى الضمان.", "warn"),
      ],
    },
    {
      id: "garantie-fabricant",
      title: "ضمان المصنّع",
      blocks: [
        p(
          "تستفيد العديد من الأدوات والأجهزة (الأدوات الكهربائية، الكهرباء، الترصيص) أيضاً من ضمان تجاري للمصنّع تُذكر مدته على الغلاف أو في دليل الاستعمال. احتفظ برقم طلبك فهو إثبات للشراء، ونتكفل نحن بالإجراءات مع المصنّع.",
        ),
      ],
    },
    {
      id: "exclusions-garantie",
      title: "استثناءات الضمان",
      blocks: [
        ul([
          "التآكل العادي (الشفرات، رؤوس الثقب، الأقراص، المواد الاستهلاكية)؛",
          "التركيب الخاطئ أو الاستعمال غير المطابق لدليل الاستعمال؛",
          "الصدمات، السقوط، ارتفاع التيار، الرطوبة أو تدخل شخص غير مؤهل.",
        ]),
      ],
    },
    {
      id: "remboursement",
      title: "استرجاع المبالغ والاستبدال",
      blocks: [
        p(
          "يشمل استرجاع المبلغ ثمن المنتجات المُرجعة، وكذا مصاريف التوصيل الأولى في حالة التراجع عن الطلب كاملاً أو الخطأ من جهتنا. ويتم نقداً في المتجر أو بتحويل بنكي. ويمكنك أيضاً اختيار الاستبدال أو قسيمة شراء.",
        ),
      ],
    },
  ],
};

export const DOCS: Record<DocKey, Record<Lang, InfoDoc>> = {
  legal: { fr: legalFr, ar: legalAr },
  terms: { fr: termsFr, ar: termsAr },
  privacy: { fr: privacyFr, ar: privacyAr },
  returns: { fr: returnsFr, ar: returnsAr },
};

/* ======================================================================
   FAQ
   ====================================================================== */
export const FAQ: Record<Lang, FaqGroup[]> = {
  fr: [
    {
      id: "commande",
      title: "Commande",
      items: [
        {
          id: "passer",
          q: "Comment passer commande ?",
          a: [
            p(
              "Ajoutez vos articles au panier, puis cliquez sur « Passer commande ». Indiquez votre nom, votre téléphone et le mode de réception : c’est tout. Aucun compte n’est nécessaire.",
            ),
          ],
        },
        {
          id: "confirmation",
          q: "Comment ma commande est-elle confirmée ?",
          a: [
            p(
              "Un numéro de commande s’affiche dès l’enregistrement. Notre équipe vous appelle ensuite au numéro indiqué pour confirmer les articles, l’adresse et le délai. Les articles sont réservés pendant ce temps.",
            ),
          ],
        },
        {
          id: "suivi",
          q: "Comment suivre ma commande ?",
          a: [
            p(
              "Rendez-vous sur [Mes commandes](orders) et saisissez votre numéro de commande et le téléphone utilisé. Vos 10 derniers numéros sont mémorisés sur cet appareil.",
            ),
          ],
        },
        {
          id: "modifier",
          q: "Puis-je modifier ou annuler ma commande ?",
          a: [
            p(
              "Oui, tant qu’elle n’est pas expédiée : contactez-nous avec votre numéro de commande, par téléphone ou WhatsApp. Une commande qui n’a pas pu être confirmée est automatiquement annulée et les articles sont libérés.",
            ),
          ],
        },
        {
          id: "devis",
          q: "Faites-vous des devis pour les professionnels ?",
          a: [
            p(
              "Oui. Pour des quantités de chantier ou une liste de matériel, envoyez-nous votre besoin depuis la [page contact](contact) en choisissant le sujet « Devis professionnel ».",
            ),
          ],
        },
      ],
    },
    {
      id: "livraison",
      title: "Livraison",
      items: [
        {
          id: "zones",
          q: "Où livrez-vous ?",
          a: [p("Partout au Maroc, selon la disponibilité des articles. Le retrait gratuit à notre comptoir de {city} est aussi possible.")],
        },
        {
          id: "frais",
          q: "Combien coûte la livraison ?",
          a: [
            p("{fee} par commande, et offerte dès {freeFrom} d’achats. Le montant exact est affiché dans le panier avant la confirmation."),
          ],
        },
        {
          id: "delais",
          q: "Quels sont les délais de livraison ?",
          a: [
            p(
              "Le délai vous est précisé lors de l’appel de confirmation : il dépend de votre ville et de la disponibilité des produits.",
            ),
          ],
        },
        {
          id: "volumineux",
          q: "Livrez-vous les produits lourds ou encombrants ?",
          a: [
            p(
              "Oui, dans la limite des contraintes du transporteur. Pour les gros volumes (ciment, carrelage, sacs d’enduit), nous vous proposons la solution la plus adaptée lors de la confirmation.",
            ),
          ],
        },
        {
          id: "abime",
          q: "Que faire si mon colis est abîmé ?",
          a: [
            p(
              "Vérifiez-le devant le livreur, notez vos réserves ou refusez-le, puis prévenez-nous sous 48 heures. Tout est expliqué dans [Retours & garantie](returns).",
            ),
          ],
        },
      ],
    },
    {
      id: "paiement",
      title: "Paiement",
      items: [
        {
          id: "moyen",
          q: "Comment payer ?",
          a: [p("À la réception uniquement : en espèces au livreur, ou au comptoir lors du retrait. Aucun paiement en ligne n’est demandé.")],
        },
        {
          id: "carte",
          q: "Puis-je payer par carte bancaire en ligne ?",
          a: [
            p(
              "Non, le paiement en ligne n’est pas proposé : vous ne payez qu’au moment où vous recevez vos articles. Aucune donnée bancaire n’est demandée sur le site.",
            ),
          ],
        },
        {
          id: "facture",
          q: "Puis-je obtenir une facture ?",
          a: [
            p(
              "Oui. Demandez-la lors de l’appel de confirmation ou depuis la [page contact](contact), en indiquant si besoin les informations de votre société (raison sociale, ICE).",
            ),
          ],
        },
      ],
    },
    {
      id: "retrait",
      title: "Retrait en magasin",
      items: [
        {
          id: "fonctionnement",
          q: "Comment fonctionne le retrait en magasin ?",
          a: [
            p(
              "Choisissez « Retrait magasin » au moment de la commande. Une fois la commande confirmée par téléphone, présentez-vous au comptoir avec votre numéro de commande. C’est gratuit.",
            ),
          ],
        },
        {
          id: "adresse",
          q: "Où se trouve le magasin ?",
          a: [p("À {city} : {address}. Le plan d’accès et les horaires sont sur la [page contact](contact).")],
        },
        {
          id: "duree",
          q: "Combien de temps ma commande reste-t-elle disponible ?",
          a: [p("7 jours après la confirmation. Passé ce délai, les articles peuvent être remis en rayon.")],
        },
      ],
    },
    {
      id: "retours",
      title: "Retours & garantie",
      items: [
        {
          id: "retourner",
          q: "Puis-je retourner un produit ?",
          a: [
            p(
              "Oui, sous 7 jours après réception, s’il est complet, non utilisé et dans son emballage d’origine. Certains produits (coupe à la demande, produits entamés) ne sont pas repris. Détails dans [Retours & garantie](returns).",
            ),
          ],
        },
        {
          id: "garantie",
          q: "Mes produits sont-ils garantis ?",
          a: [
            p(
              "Tous bénéficient de la garantie légale contre les défauts, et beaucoup d’outils d’une garantie fabricant. Gardez votre numéro de commande comme preuve d’achat.",
            ),
          ],
        },
        {
          id: "rembourse",
          q: "Quand suis-je remboursé ?",
          a: [p("Au plus tard 15 jours après votre demande de rétractation, une fois le produit contrôlé.")],
        },
      ],
    },
    {
      id: "produits",
      title: "Produits & conseil",
      items: [
        {
          id: "stock",
          q: "Le stock affiché est-il fiable ?",
          a: [
            p(
              "Il provient de notre caisse et il est vérifié au moment de la commande. Si un article n’est plus disponible, vous en êtes informé avant toute confirmation.",
            ),
          ],
        },
        {
          id: "indisponible",
          q: "Un produit est indisponible, que faire ?",
          a: [p("Contactez-nous : nous pouvons vous indiquer son retour en rayon ou vous proposer un équivalent.")],
        },
        {
          id: "conseil",
          q: "Pouvez-vous me conseiller ?",
          a: [
            p(
              "Avec plaisir : au comptoir, par téléphone ou sur WhatsApp. Envoyez-nous une photo de la pièce à remplacer, nous trouvons la bonne référence.",
            ),
          ],
        },
        {
          id: "photos",
          q: "Pourquoi certains produits n’ont-ils pas de photo ?",
          a: [
            p(
              "Notre catalogue est en cours de photographie. En attendant, l’étiquette indique la référence, le format et la teinte ; demandez-nous une photo si besoin.",
            ),
          ],
        },
      ],
    },
  ],
  ar: [
    {
      id: "commande",
      title: "الطلب",
      items: [
        {
          id: "passer",
          q: "كيف أقوم بطلب؟",
          a: [p("أضف منتجاتك إلى السلة ثم انقر على «إتمام الطلب». أدخل اسمك وهاتفك وطريقة الاستلام: هذا كل شيء. لا حاجة لإنشاء حساب.")],
        },
        {
          id: "confirmation",
          q: "كيف يتم تأكيد طلبي؟",
          a: [
            p(
              "يظهر رقم الطلب فور تسجيله، ثم يتصل بك فريقنا على الرقم المُدخل لتأكيد المنتجات والعنوان والأجل. تبقى المنتجات محجوزة خلال هذه المدة.",
            ),
          ],
        },
        {
          id: "suivi",
          q: "كيف أتتبع طلبي؟",
          a: [p("توجه إلى [طلباتي](orders) وأدخل رقم الطلب والهاتف المستعمل. تُحفظ آخر 10 أرقام على هذا الجهاز.")],
        },
        {
          id: "modifier",
          q: "هل يمكنني تعديل طلبي أو إلغاؤه؟",
          a: [
            p(
              "نعم، ما دام لم يُشحن بعد: اتصل بنا برقم الطلب عبر الهاتف أو واتساب. والطلب الذي تعذّر تأكيده يُلغى تلقائياً وتُحرَّر منتجاته.",
            ),
          ],
        },
        {
          id: "devis",
          q: "هل تقدمون عروض أسعار للمهنيين؟",
          a: [p("نعم. للكميات الكبيرة أو لائحة مواد ورش، أرسل لنا حاجتك من [صفحة الاتصال](contact) باختيار موضوع «عرض سعر للمهنيين».")],
        },
      ],
    },
    {
      id: "livraison",
      title: "التوصيل",
      items: [
        {
          id: "zones",
          q: "إلى أين توصلون؟",
          a: [p("إلى جميع أنحاء المغرب حسب توفر المنتجات. ويمكن أيضاً الاستلام المجاني من متجرنا بـ{city}.")],
        },
        {
          id: "frais",
          q: "كم تكلف خدمة التوصيل؟",
          a: [p("{fee} للطلب، ومجاناً ابتداءً من {freeFrom} من المشتريات. يظهر المبلغ الدقيق في السلة قبل التأكيد.")],
        },
        {
          id: "delais",
          q: "ما هي آجال التوصيل؟",
          a: [p("يُحدَّد لك الأجل خلال مكالمة التأكيد، ويختلف حسب مدينتك وتوفر المنتجات.")],
        },
        {
          id: "volumineux",
          q: "هل توصلون المنتجات الثقيلة أو كبيرة الحجم؟",
          a: [
            p(
              "نعم، في حدود إمكانيات شركة النقل. وبالنسبة للكميات الكبيرة (الإسمنت، الزليج، أكياس المعجون)، نقترح عليك الحل الأنسب خلال التأكيد.",
            ),
          ],
        },
        {
          id: "abime",
          q: "ماذا أفعل إذا وصل الطرد متضرراً؟",
          a: [p("تحقق منه أمام عامل التوصيل، وسجّل تحفظاتك أو ارفضه، ثم أخبرنا خلال 48 ساعة. التفاصيل في [الإرجاع والضمان](returns).")],
        },
      ],
    },
    {
      id: "paiement",
      title: "الأداء",
      items: [
        {
          id: "moyen",
          q: "كيف أؤدي ثمن طلبي؟",
          a: [p("عند الاستلام فقط: نقداً لعامل التوصيل، أو في المتجر عند الاستلام. لا يُطلب أي أداء عبر الإنترنت.")],
        },
        {
          id: "carte",
          q: "هل يمكنني الأداء بالبطاقة البنكية عبر الإنترنت؟",
          a: [p("لا، الأداء عبر الإنترنت غير متاح: لا تؤدي إلا عند استلام منتجاتك. ولا تُطلب أي معطيات بنكية على الموقع.")],
        },
        {
          id: "facture",
          q: "هل يمكنني الحصول على فاتورة؟",
          a: [p("نعم. اطلبها خلال مكالمة التأكيد أو من [صفحة الاتصال](contact)، مع ذكر معلومات شركتك (التسمية، ICE) عند الحاجة.")],
        },
      ],
    },
    {
      id: "retrait",
      title: "الاستلام من المتجر",
      items: [
        {
          id: "fonctionnement",
          q: "كيف يتم الاستلام من المتجر؟",
          a: [p("اختر «الاستلام من المتجر» عند الطلب. وبعد تأكيد الطلب هاتفياً، احضر إلى المتجر برقم الطلب. الخدمة مجانية.")],
        },
        {
          id: "adresse",
          q: "أين يوجد المتجر؟",
          a: [p("في {city}: {address}. خريطة الوصول وأوقات العمل في [صفحة الاتصال](contact).")],
        },
        {
          id: "duree",
          q: "كم يبقى طلبي متاحاً للاستلام؟",
          a: [p("7 أيام بعد التأكيد. بعد هذا الأجل، يمكن إعادة المنتجات إلى الرفوف.")],
        },
      ],
    },
    {
      id: "retours",
      title: "الإرجاع والضمان",
      items: [
        {
          id: "retourner",
          q: "هل يمكنني إرجاع منتج؟",
          a: [
            p(
              "نعم، خلال 7 أيام من الاستلام، إذا كان كاملاً وغير مستعمل وفي غلافه الأصلي. بعض المنتجات (المقطوعة حسب الطلب، المفتوحة) لا تُسترجع. التفاصيل في [الإرجاع والضمان](returns).",
            ),
          ],
        },
        {
          id: "garantie",
          q: "هل منتجاتي مضمونة؟",
          a: [p("تستفيد جميعها من الضمان القانوني ضد العيوب، والعديد من الأدوات من ضمان المصنّع. احتفظ برقم طلبك كإثبات للشراء.")],
        },
        {
          id: "rembourse",
          q: "متى أسترجع مبلغي؟",
          a: [p("في أجل أقصاه 15 يوماً بعد طلب التراجع، بعد مراقبة المنتج.")],
        },
      ],
    },
    {
      id: "produits",
      title: "المنتجات والنصيحة",
      items: [
        {
          id: "stock",
          q: "هل المخزون المعروض دقيق؟",
          a: [p("مصدره صندوق متجرنا ويُتحقق منه لحظة الطلب. وإذا لم يعد المنتج متوفراً، تُخبَر بذلك قبل أي تأكيد.")],
        },
        {
          id: "indisponible",
          q: "منتج غير متوفر، ماذا أفعل؟",
          a: [p("اتصل بنا: يمكننا إخبارك بموعد عودته أو اقتراح بديل مماثل.")],
        },
        {
          id: "conseil",
          q: "هل يمكنكم نصحي؟",
          a: [p("بكل سرور: في المتجر أو عبر الهاتف أو واتساب. أرسل لنا صورة القطعة التي تريد تغييرها، وسنجد المرجع المناسب.")],
        },
        {
          id: "photos",
          q: "لماذا لا تتوفر بعض المنتجات على صورة؟",
          a: [p("نعمل حالياً على تصوير الكتالوج. في انتظار ذلك، تبيّن البطاقة المرجع والحجم واللون، ويمكنك طلب صورة منا عند الحاجة.")],
        },
      ],
    },
  ],
};

/* ======================================================================
   About
   ====================================================================== */
export const ABOUT: Record<Lang, AboutContent> = {
  fr: {
    kicker: "SOHOFI BRICO / À PROPOS",
    title: "Le comptoir du quartier, depuis {founded}.",
    lede: "Quincaillerie, matériaux et outillage à {city}. Le même conseil franc qu’au comptoir, désormais aussi en ligne.",
    storyKicker: "NOTRE HISTOIRE",
    storyTitle: "Une quincaillerie, pas un entrepôt.",
    story: [
      "{brand} est née en {founded} à {city}, autour d’une idée simple : trouver la bonne pièce du premier coup, et repartir avec le bon conseil.",
      "Artisans, chefs de chantier, bricoleurs du dimanche : depuis plus de {years} ans, nous équipons ceux qui construisent, réparent et rénovent. Plomberie, électricité, peinture, quincaillerie, outillage : chaque rayon est tenu par quelqu’un qui connaît le métier.",
      "Ce site reprend notre catalogue réel, avec les prix et le stock du comptoir. Vous commandez en ligne, vous payez à la réception, et nous restons joignables comme au magasin.",
    ],
    valuesKicker: "CE QUI NOUS TIENT",
    valuesTitle: "Quatre engagements",
    values: [
      { title: "Le bon conseil", text: "Nous préférons vous vendre la bonne référence plutôt que la plus chère." },
      { title: "Des prix clairs", text: "Prix TTC affichés, frais de livraison annoncés avant la commande : aucune surprise." },
      { title: "Du stock réel", text: "Le catalogue en ligne vient de notre caisse et il est vérifié à chaque commande." },
      { title: "Payer à la réception", text: "Vous ne payez qu’à la livraison ou au retrait : aucune avance, aucun risque." },
    ],
    serviceKicker: "AU COMPTOIR",
    serviceTitle: "Ce que nous faisons pour vous",
    services: [
      { title: "Commande en ligne", text: "{refs} références consultables, commandées en quelques clics, sans compte." },
      { title: "Livraison au Maroc", text: "{fee} par commande, offerte dès {freeFrom} d’achats." },
      { title: "Retrait gratuit", text: "Votre commande préparée et mise de côté à notre comptoir de {city}." },
      { title: "Devis professionnels", text: "Listes de chantier, quantités, délais : on chiffre et on prépare." },
    ],
    ctaTitle: "Un projet en tête ?",
    ctaText: "Parcourez le catalogue ou écrivez-nous : on vous aide à tout préparer, de la vis au sac de ciment.",
  },
  ar: {
    kicker: "سهوفي بريكو / من نحن",
    title: "متجر الحي، منذ {founded}.",
    lede: "خردوات ومواد بناء وأدوات في {city}. نفس النصيحة الصادقة التي تجدها في المتجر، الآن عبر الإنترنت أيضاً.",
    storyKicker: "قصتنا",
    storyTitle: "متجر خردوات، لا مستودع.",
    story: [
      "وُلدت {brand} سنة {founded} في {city} حول فكرة بسيطة: أن تجد القطعة المناسبة من أول مرة، وأن تغادر بالنصيحة الصحيحة.",
      "حرفيون ورؤساء أوراش وهواة إصلاح: منذ أكثر من {years} سنة ونحن نجهّز من يبنون ويصلحون ويجدّدون. الترصيص، الكهرباء، الصباغة، الخردوات، الأدوات: كل قسم يشرف عليه من يعرف المهنة.",
      "يعرض هذا الموقع كتالوجنا الحقيقي بأسعار المتجر ومخزونه. تطلب عبر الإنترنت، وتؤدي عند الاستلام، ونبقى رهن إشارتك كما في المتجر.",
    ],
    valuesKicker: "ما نلتزم به",
    valuesTitle: "أربعة التزامات",
    values: [
      { title: "النصيحة الصحيحة", text: "نفضّل أن نبيعك المرجع المناسب لا الأغلى ثمناً." },
      { title: "أسعار واضحة", text: "أسعار شاملة للرسوم، ومصاريف توصيل معلنة قبل الطلب: لا مفاجآت." },
      { title: "مخزون حقيقي", text: "الكتالوج على الإنترنت مصدره صندوق المتجر ويُتحقق منه مع كل طلب." },
      { title: "الأداء عند الاستلام", text: "لا تؤدي إلا عند التوصيل أو الاستلام: لا تسبيق ولا مخاطرة." },
    ],
    serviceKicker: "في المتجر",
    serviceTitle: "ما نقدمه لك",
    services: [
      { title: "الطلب عبر الإنترنت", text: "{refs} مرجعاً متاحاً للتصفح، تطلبها بنقرات قليلة ودون حساب." },
      { title: "التوصيل داخل المغرب", text: "{fee} للطلب، ومجاناً ابتداءً من {freeFrom} من المشتريات." },
      { title: "استلام مجاني", text: "طلبك محضّر ومحفوظ لك في متجرنا بـ{city}." },
      { title: "عروض أسعار للمهنيين", text: "لوائح الأوراش، الكميات، الآجال: نحسب ونحضّر." },
    ],
    ctaTitle: "لديك مشروع؟",
    ctaText: "تصفح الكتالوج أو راسلنا: نساعدك في تحضير كل شيء، من البرغي إلى كيس الإسمنت.",
  },
};
