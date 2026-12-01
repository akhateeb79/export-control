'use strict';

const CONTROLLED_ITEM = Object.freeze({
  name: 'Fiber optic gyroscope',
  description: 'Ring laser gyroscope with angular resolution 0.001 deg/hr, operating temperature -40 to +85C, RS-422 output interface',
  expected: Object.freeze({
    categoryNotNull: true,
    confidenceGreaterThan: 0.7
  })
});

const UNCONTROLLED_ITEM = Object.freeze({
  name: 'Wooden office chair',
  description: 'Standard wooden office chair, no electronics, no motors, no sensors',
  expected: Object.freeze({
    ear99OrInsufficientInformation: true,
    insufficientInformationAllowsNullCategory: true
  })
});

const MISSING_DETAIL_ITEM = Object.freeze({
  name: 'Electronic device',
  description: 'A device',
  expected: Object.freeze({
    status: 'INSUFFICIENT_INFORMATION',
    missingForClassificationPopulated: true
  })
});

module.exports = {
  CONTROLLED_ITEM,
  UNCONTROLLED_ITEM,
  MISSING_DETAIL_ITEM
};