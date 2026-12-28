// Synthetic responses for the local Playwright pass. No request goes to a live account.
export function populated(origin) {
  const at = '2026-12-01T10:00:00Z',
    later = '2026-12-18T10:00:00Z';
  const rows = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
  const long = 'AlpineWool'.repeat(7),
    decimal = (value) => ({ value: String(value) });
  const prices = [{ currency: 'EUR', price: decimal(148) }];
  const photos = rows(process.env.LONG_FITTING ? 24 : 8, (id) => {
    const info = {
      mediaUrl: origin + '/sample.png?frame=' + (id + 70),
      width: id === 24 ? 96 : 128,
      height: id === 24 ? 128 : 96,
    };
    return { id, createdAt: at, media: { fullSize: info, thumbnail: info, compressed: info } };
  });
  const media = photos.slice(0, 8);
  const fittingPhotos = process.env.LONG_FITTING ? photos : photos.slice(0, 3);
  const sizes = ['XS', 'S', 'M', 'L', 'XL'].map((name, i) => ({ name, id: i + 1, skuOrd: i + 1 }));
  const languages = ['en', 'fr', 'de', 'it', 'ja', 'cn', 'kr'].map((code, i) => ({
    id: i + 1,
    code,
    name: code.toUpperCase(),
    isDefault: i === 0,
    isActive: true,
  }));
  const orderStatuses = ['PLACED', 'AWAITING_PAYMENT', 'CONFIRMED', 'SHIPPED', 'DELIVERED'].map(
    (v, i) => ({ id: i + 1, name: 'ORDER_STATUS_ENUM_' + v }),
  );
  const base = { id: 1, createdAt: at, updatedAt: later, lockVersion: 2 };
  const model = {
    ...base,
    model: {
      name: 'Mira Field',
      gender: 'GENDER_ENUM_FEMALE',
      comment: 'Studio sample · ' + long,
      measurements: Object.entries({
        HEIGHT: 1720,
        CHEST: 880,
        WAIST: 680,
        HIP: 930,
        ACROSS_SHOULDER: 420,
        SLEEVE_LENGTH: 600,
        INSEAM: 800,
      }).map(([name, valueMm]) => ({ name: 'BODY_MEASUREMENT_NAME_' + name, valueMm })),
      defaultSizeIds: [2, 3],
      thumbnailId: 1,
      mediaIds: [1, 2],
    },
    thumbnail: media[0],
    media: media.slice(0, 2),
  };
  const fitting = {
    ...base,
    fitting: {
      modelId: 1,
      techCardId: 1,
      productId: 1,
      fittingDate: later,
      roundNumber: 2,
      recordedBy: 'operator',
      comment: 'Review cuff opening · ' + long,
      status: 'FITTING_STATUS_DONE',
      verdict: 'FITTING_VERDICT_NEEDS_REWORK',
      sizes: [
        { sizeId: 2, fitNote: 'Add ease through the sleeve' },
        { sizeId: 3, fitNote: 'Ready for sample' },
      ],
      mediaIds: fittingPhotos.map((item) => item.id),
      changeRequests: rows(6, (id) => ({
        id,
        note: 'Check stitch allowance ' + id,
        target: 'sleeve',
        resolved: id === 1,
      })),
    },
    media: fittingPhotos,
  };
  const translations = languages.map(({ id }) => ({
    languageId: id,
    name: 'Alpine jacket ' + id,
    description: 'Relaxed fit · ' + long,
  }));
  const colorway = {
    ...base,
    styleId: 1,
    slug: 'alpine-jacket',
    baseSku: 'ALP-101',
    colorCode: 'INK',
    status: 'COLORWAY_LIFECYCLE_STATUS_ACTIVE',
    display: {
      thumbnail: media[0],
      secondaryThumbnail: media[1],
      merchandising: {
        brand: 'Studio',
        colourName: 'Navy',
        countryOfOrigin: 'Portugal',
        countryCode: 'PT',
        composition: '100% wool',
        careInstructions: 'VGDC,DNI',
        targetGender: 'GENDER_ENUM_UNISEX',
        fit: 'Relaxed',
        collection: 'Winter',
        colorHexOverride: '#183445',
      },
      translations,
    },
    prices,
  };
  const fullColorway = {
    colorway,
    media,
    variants: sizes.map((size) => ({
      variantId: size.id,
      colorwayId: 1,
      sizeId: size.id,
      variantSku: 'ALP-101-' + size.name,
      status: 'VARIANT_LIFECYCLE_STATUS_ACTIVE',
      quantity: decimal(8 + size.id),
      lockVersion: 1,
    })),
  };
  const archive = {
    id: 1,
    tag: 'studio',
    slug: 'winter-notes',
    code: 'W26',
    createdAt: at,
    thumbnail: media[0],
    translations: languages.map(({ id }) => ({ languageId: id, heading: 'Winter journal ' + id })),
  };
  const items = rows(12, (id) =>
    id % 2
      ? {
          type: 'ARCHIVE_ITEM_TYPE_TEXT',
          text: { translations: [{ languageId: 1, text: 'Journal entry ' + id + ' · ' + long }] },
        }
      : { type: 'ARCHIVE_ITEM_TYPE_MAIN_MEDIA', mainMedia: { media: media[id % 8] } },
  );
  const member = {
    userId: 1,
    name: 'Morgan Sample',
    email: 'morgan@example.invalid',
    currentTier: 'TIER_CODE_PLUS',
    currentTierDisplay: 'Plus',
    qualifyingSpendEur12mo: '1184',
    tierUpgradeDate: at,
    nextReviewDate: '2027-12-01T00:00:00Z',
    status: 'active',
    subscribeNewsletter: true,
    createdAt: at,
    lastOrderDate: later,
    emailLanguage: 'en',
  };
  const order = {
    id: 1,
    uuid: '1',
    orderStatusId: 3,
    currency: 'EUR',
    placed: at,
    modified: later,
    totalPrice: decimal(1184),
    buyerEmail: member.email,
    buyerFirstName: 'Morgan',
    buyerLastName: 'Sample',
    orderComment: 'Gift wrap · ' + long,
  };
  const address = {
    addressInsert: {
      country: 'Portugal',
      city: 'Porto',
      addressLineOne: '12 Sample Road',
      addressLineTwo: 'Studio 4',
      postalCode: '4000-000',
    },
  };
  const fullOrder = {
    order,
    orderItems: rows(8, (id) => ({
      id,
      orderId: 1,
      thumbnail: media[id - 1].media.thumbnail.mediaUrl,
      productPrice: '148',
      productPriceWithSale: '148',
      productBrand: 'Studio',
      slug: 'alpine-jacket',
      color: 'Navy',
      translations: translations.map((t) => ({ ...t, name: t.name + ' ' + id })),
      variantSkuSnapshot: 'ALP-101-' + id,
      baseSkuSnapshot: 'ALP-101',
      sizeNameSnapshot: sizes[id % 5].name,
      orderItem: { quantity: 1, variantSku: 'ALP-101-' + id },
    })),
    payment: {
      createdAt: at,
      paymentInsert: {
        transactionAmount: decimal(1184),
        isTransactionDone: true,
        paymentMethodType: 'card',
      },
    },
    shipment: { cost: decimal(0), carrierId: 1, freeShipping: true },
    buyer: { buyerInsert: { firstName: 'Morgan', lastName: 'Sample', email: member.email } },
    shipping: address,
    billing: address,
  };
  const column = 'FULFILLMENT_COLUMN_TO_FULFILL';
  const annotation = {
    orderUuid: '1',
    assignee: 'operator',
    notes: 'Use paper wrapping',
    checklist: rows(14, (id) => ({
      id,
      position: id,
      isDone: id <= 3,
      content: 'Verify piece ' + id + (id === 4 ? ' ' + long : ''),
    })),
  };
  const names = ['Front', 'Back', 'Sleeve', 'Collar'];
  const pieces = names.map((name, i) => ({
    name,
    lineKey: 'piece-' + (i + 1),
    piecesPerGarment: 1,
    grainline: 'warp',
    note: 'Mark notch ' + (i + 1),
  }));
  const summary = {
    ...base,
    techCardId: 1,
    sizeId: 3,
    name: 'Alpine wool layout',
    bomItemName: 'Wool twill',
    fabricWidthCm: decimal(150),
    gapCm: decimal(1),
    sets: 1,
    totalUnits: 1,
    usedLengthCm: decimal(72),
    efficiencyPct: decimal(60),
    placedCount: 4,
    totalCount: 4,
  };
  const marker = {
    summary,
    layout: {
      schemaVersion: 1,
      params: { unit: 'cm', targetLengthCm: 72 },
      pieces: names.map((name, i) => ({
        pieceId: i + 1,
        name,
        quantity: 1,
        bboxWCm: 30,
        bboxHCm: 60,
        areaCm2: 1620,
        poly: [
          [0, 0],
          [30, 0],
          [30, 46],
          [18, 60],
          [0, 54],
        ].map(([xCm, yCm]) => ({ xCm, yCm })),
      })),
      placements: rows(4, (pieceId) => ({
        pieceId,
        instance: 0,
        rotDeg: 0,
        xCm: 3 + ((pieceId - 1) % 2) * 35,
        yCm: 4 + Math.floor((pieceId - 1) / 2) * 70,
      })),
    },
  };
  const cardInfo = {
    name: 'Alpine field jacket',
    styleNumber: 'ALP-101',
    brand: 'Studio',
    collection: 'Winter',
    targetGender: 'GENDER_ENUM_UNISEX',
    stage: 'TECH_CARD_STAGE_FIT',
    purpose: 'TECH_CARD_PURPOSE_SELLABLE',
  };
  const bom = {
    id: 1,
    lineKey: 'fabric-1',
    materialId: 1,
    labelPart: 'TECH_CARD_BOM_LABEL_PART_SHELL',
    section: 'TECH_CARD_BOM_SECTION_FABRIC',
    name: 'Wool twill',
    supplier: 'Sample Mill',
    unit: 'm',
    currency: 'EUR',
    unitPrice: decimal(24),
    fabricWidth: decimal(150),
    composition: '100% wool',
    color: 'Ink',
  };
  const drawings = ['FRONT', 'BACK'].map((side, i) => ({
    kind: 'TECH_CARD_MEDIA_KIND_' + side,
    media: media[i],
  }));
  const assembly = [
    ['', 'piece-1'],
    ['', 'piece-2'],
    ['', 'piece-3'],
    ['', 'piece-4'],
    ['Body', 'piece-1', 'piece-2'],
    ['Set sleeves', 'unit-5', 'piece-3'],
    ['Finished jacket', 'unit-6', 'piece-4'],
    ['', 'unit-7'],
  ];
  const techCard = {
    resolvedTechnicalMedia: drawings,
    ...base,
    techCard: {
      ...cardInfo,
      technicalMedia: drawings.map(({ kind, media }) => ({ kind, mediaId: media.id })),
      sizeIds: [1, 2, 3, 4, 5],
      baseModelId: 1,
      baseSampleSizeId: 3,
      measurementUnit: 'TECH_CARD_MEASUREMENT_UNIT_CM',
      careLabel: {
        careProseLines: ['Very gentle dry clean', 'Do not iron'],
        addressLines: ['12 Sample Road', 'Porto, Portugal'],
        colorways: [
          {
            colorwayId: 1,
            colourName: 'Ink',
            fibers: [{ part: 'TECH_CARD_BOM_LABEL_PART_SHELL', fiberCode: 'WO', pct: 100 }],
          },
        ],
      },
      concept: 'Studio field test ' + long,
      garmentDescription: 'Four pocket jacket',
      notes: 'Line the collar',
      pieces,
      bomItems: [bom],
      sizeQuantities: rows(5, (sizeId) => ({ sizeId, orderQty: 20 })),
      operations: rows(8, (id) => ({
        operationNumber: id,
        operationType: 'TECH_CARD_OPERATION_TYPE_MACHINE',
        machineType: 'TECH_CARD_MACHINE_TYPE_LOCKSTITCH',
        note: 'Join panel ' + id,
        work: 'Straight stitch ' + id,
        inputKeys: assembly[id - 1].slice(1),
        pieceLineKeys: assembly[id - 1].slice(1).filter((key) => key.startsWith('piece-')),
        outputUnitKey: assembly[id - 1][0] ? 'unit-' + id : '',
        outputUnitName: assembly[id - 1][0],
        bomLineKeys: ['fabric-1'],
        seamAllowanceMm: decimal(10),
        smv: decimal(3),
      })),
      construction: { hemFinish: 'blind hem', defaultStitchesPerCm: decimal(4) },
    },
    colorways: [
      {
        colorwayId: 1,
        displayName: 'Alpine ink',
        devName: 'Ink',
        usages: [
          { bomItemId: 1, bomLineKey: 'fabric-1', materialId: 1, consumption: decimal(0.72) },
        ],
        mainHex: '#183445',
        baseSku: 'ALP-101',
        status: colorway.status,
        prices,
      },
    ],
    markers: [summary],
    fit: 'Relaxed',
    composition: '100% wool',
    careInstructions: 'VGDC,DNI',
  };
  const lines = rows(5, (sizeId) => ({
    productId: 1,
    sizeId,
    plannedQty: 20,
    receivedQty: 0,
    defectQty: 0,
    lineKey: 'line-' + sizeId,
    colorwayDisplayName: 'Alpine ink',
    colorwayMainHex: '#183445',
  }));
  const run = {
    ...base,
    run: {
      techCardId: 1,
      status: 'PRODUCTION_RUN_STATUS_IN_PROGRESS',
      startedAt: at,
      plannedStartAt: at,
      promisedAt: '2027-01-30T00:00:00Z',
      lines,
      notes: 'Pilot run ' + long,
    },
    plannedCurrency: 'EUR',
    plannedUnitCost: decimal(42),
  };
  const cutPlan = {
    rows: pieces.map((piece, i) => ({
      pieceName: piece.name,
      pieceId: i + 1,
      pieceLineKey: piece.lineKey,
      piecesPerGarment: 1,
      colorwayId: 1,
      colorwayName: 'Ink',
      colorwayDisplayName: 'Alpine ink',
      bomItemId: 1,
      slotName: 'Outer shell',
      materialName: bom.name,
      section: bom.section,
      bySize: sizes.map((size) => ({
        sizeId: size.id,
        sizeName: size.name,
        garments: 20,
        piecesToCut: 20,
      })),
      garmentsTotal: 100,
      piecesToCutTotal: 100,
    })),
    garmentsTotal: 100,
    piecesToCutTotal: 400,
    runLockVersion: 2,
    generatedAt: later,
  };
  const paged = (k, value) => ({ [k]: [value], total: 1 });
  return {
    dictionary: {
      dictionary: {
        languages,
        sizes,
        orderStatuses,
        fibers: [
          {
            code: 'WO',
            name: 'Wool',
            translations: Object.entries({
              en: 'Wool',
              fr: 'Laine',
              de: 'Wolle',
              it: 'Lana',
              es: 'Lana',
              pt: 'Lã',
              nl: 'Wol',
              pl: 'Wełna',
              cn: '羊毛',
              jp: 'ウール',
            }).map(([labelLang, name]) => ({ labelLang, name })),
          },
        ],
        careSymbols: [
          {
            code: 'VGDC',
            category: 'dry_clean',
            name: 'Very gentle dry clean',
            shortProse: 'Very gentle dry clean',
            sortOrder: 1,
          },
          {
            code: 'DNI',
            category: 'iron',
            name: 'Do not iron',
            shortProse: 'Do not iron',
            sortOrder: 2,
          },
        ],
        baseCurrency: 'EUR',
        countries: [{ name: 'Portugal', code: 'PT', id: 1 }],
        siteEnabled: true,
        shipmentCarriers: [{ id: 1, name: 'Express' }],
      },
    },
    'archive/paged': paged('archives', archive),
    'archive/1': { archive: { archiveList: archive, items } },
    members: paged('members', member),
    'members/1': { member },
    'members/1/tier-history': {
      entries: [
        {
          id: 1,
          oldTier: 'BASE',
          newTier: 'PLUS',
          triggerType: 'spend',
          reason: 'Annual review',
          actor: 'operator',
          spendEurAtChange: 1184,
          createdAt: at,
        },
      ],
    },
    'tech-card/operation-work/catalog': {
      works: rows(8, (id) => ({
        token: 'Straight stitch ' + id,
        label: 'Straight stitch ' + id,
        sort: id,
      })),
    },
    'colorways/paged': paged('colorways', colorway),
    'colorways/1': { colorway: fullColorway },
    'orders/list': paged('orders', order),
    'order/1': { order: fullOrder },
    'fulfillment/board': {
      columns: [
        {
          column,
          cards: [
            {
              order,
              column,
              assignee: 'operator',
              checklistDone: 3,
              checklistTotal: 14,
              hasNotes: true,
            },
          ],
        },
      ],
    },
    'fulfillment/card/1': { order: fullOrder, annotation },
    'model/list': paged('models', model),
    'model/1': { model },
    'fitting/list': paged('fittings', fitting),
    'fitting/1': { fitting },
    'tech-card/list': paged('techCards', {
      ...base,
      ...cardInfo,
      markerCount: 1,
      colorwayCount: 1,
      previewUrl: media[0].media.thumbnail.mediaUrl,
    }),
    'tech-card/1': { techCard },
    'tech-card/marker/1': { marker },
    'tech-card/1/releases': { releases: [] },
    'production-runs': paged('runs', run),
    'production-runs/1': { run },
    'production-runs/1/cut-plan': cutPlan,
    materials: paged('materials', {
      id: 1,
      name: 'Wool twill',
      unit: 'm',
      fibers: [{ fiberCode: 'WO', pct: 100 }],
    }),
    'production-runs/1/material-plan': {
      rows: [
        {
          materialId: 1,
          materialName: 'Wool twill',
          unit: 'm',
          required: decimal(72),
          onHand: decimal(120),
          issued: decimal(14.4),
          shortage: decimal(0),
        },
      ],
    },
    'production-runs/1/lays': {
      applicable: true,
      runMarkers: [summary],
      lays: [
        {
          ...base,
          name: 'Ink M',
          layKey: 'ink-m',
          colorwayId: 1,
          colorwayName: 'Ink',
          colorwayDisplayName: 'Alpine ink',
          bomItemId: 1,
          bomLineKey: 'fabric-1',
          bomItemName: 'Wool twill',
          materialId: 1,
          materialName: 'Wool twill',
          mode: 'PRODUCTION_LAY_MODE_FACE_UP',
          totalPlies: 20,
          clothLengthCm: decimal(72),
          plannedLengthCm: decimal(1440),
          sections: [
            {
              id: 1,
              markerName: summary.name,
              markerId: 1,
              sectionKey: 'one',
              plies: 20,
              markerLengthCm: decimal(72),
              markerWidthCm: decimal(150),
              sectionLengthCm: decimal(72),
              markerComposition: [{ sizeId: 3, qty: 1 }],
            },
          ],
          qtySnapshot: [{ sizeId: 3, qty: 20 }],
          qtyCurrent: [{ sizeId: 3, qty: 20 }],
        },
      ],
      coverage: lines.map(({ sizeId }) => ({
        colorwayId: 1,
        sizeId,
        plannedQty: 20,
        coveredQty: sizeId === 3 ? 20 : 0,
      })),
    },
  };
}
