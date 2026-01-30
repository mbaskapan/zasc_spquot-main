sap.ui.define(
  ["sap/ui/core/format/NumberFormat", "sap/ui/core/format/DateFormat"],
  function (NumberFormat, DateFormat) {
    "use strict";

    return {
      dateFormatter: function (sDate) {
        if (sDate) {
          var oDateFormat = DateFormat.getDateTimeInstance({
            pattern: "dd.MM.yyyy",
          });
          return oDateFormat.format(new Date(sDate));
        }
        return sDate;
      },

      currencyValue: function (sValue) {
        if (!sValue) {
          return "";
        }
        return parseFloat(sValue).toFixed(2);
      },

      statusHighlight: function (type) {
        return type === true ? "Success" : "Error";
      },

      editableFormat: function (editable, editableDynamic, editableFields) {
        // Try to get EditableFields from multiple sources
        var list = editableFields;

        // If not passed as parameter, try to get from dealerModel
        if (list === undefined) {
          try {
            var oView = this.getView ? this.getView() : null;
            if (oView) {
              var oDealerModel = oView.getModel("dealerModel");
              if (oDealerModel) {
                list = oDealerModel.getProperty("/EditableFields");
              }
            }
          } catch (e) {
            // Ignore errors accessing view/model
          }
        }

        // Fallback to controller context
        if (list === undefined && this.oDataView && Array.isArray(this.oDataView.EditableFields)) {
          list = this.oDataView.EditableFields;
        }

        // If no EditableFields list exists OR it's empty, just return the editable state
        // This means: when EditableFields is not provided or empty, all fields are editable if formEditable is true
        if (!Array.isArray(list) || list.length === 0) {
          return editable === true;
        }

        // If form is not in edit mode, return false
        if (editable !== true) {
          return false;
        }

        // Check if the field is in the editable fields list
        return list.indexOf(editableDynamic) !== -1;
      },

      /**
       * Formats full name by combining Name1 and Name2
       * @param {string} sName1 - First name / Name1
       * @param {string} sName2 - Last name / Name2
       * @returns {string} Combined full name
       */
      formatFullName: function (sName1, sName2) {
        var sFullName = (sName1 || "") + (sName2 ? " " + sName2 : "");
        return sFullName.trim();
      },

      /**
       * Formats currency value with currency code
       * @param {number} value - Numeric value
       * @param {string} currency - Currency code (e.g., "TRY", "USD")
       * @returns {string} Formatted value with currency code
       */
      formatCurrencyValue: function (value, currency) {
        if (!value && value !== 0) {
          return "0,00 " + (currency || "");
        }

        // Format the number with grouping and decimal separators
        var formattedValue = parseFloat(value).toLocaleString('tr-TR', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2
        });

        return formattedValue + " " + (currency || "");
      },

      formatAmountOnly: function (value) {
        if (!value && value !== 0) {
          return "0,00";
        }
        return parseFloat(value).toLocaleString('tr-TR', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2
        });
      },

      /**
       * Concats name parts safely (used in Bupa search help list)
       */
      concatNameFormatter: function (s1, s2, s3, s4) {
        return [s1, s2, s3, s4].filter(function (x) { return !!x; }).join(" ").trim();
      },

      /**
       * Formats CreatedAt decimal value (yyyyMMddHHmmss) to readable date
       * @param {string|number} sValue - Decimal value in yyyyMMddHHmmss format
       * @returns {string} Formatted date string (dd.MM.yyyy)
       */
      formatCreatedAtDate: function (sValue) {
        if (!sValue) {
          return "";
        }
        var sDateStr = String(sValue);
        if (sDateStr.length < 8) {
          return sDateStr;
        }
        // Format: yyyyMMddHHmmss -> dd.MM.yyyy
        var sYear = sDateStr.substring(0, 4);
        var sMonth = sDateStr.substring(4, 6);
        var sDay = sDateStr.substring(6, 8);
        return sDay + "." + sMonth + "." + sYear;
      },

      /**
       * Removes leading zeros from ItemNo
       * @param {string|number} sValue - ItemNo value with leading zeros
       * @returns {string} ItemNo without leading zeros
       */
      removeLeadingZeros: function (sValue) {
        if (!sValue && sValue !== 0) {
          return "";
        }
        // Convert to string and remove leading zeros
        var sItemNo = String(sValue);
        // parseInt will automatically remove leading zeros, then convert back to string
        var iItemNo = parseInt(sItemNo, 10);
        if (isNaN(iItemNo)) {
          return sItemNo;
        }
        return String(iItemNo);
      },

      /**
       * Formats ParentItemNo to remove leading zeros and return empty if 0
       * @param {string|number} sValue - ParentItemNo value
       * @returns {string} Formatted ParentItemNo
       */
      formatParentItemNo: function (sValue) {
        if (!sValue && sValue !== 0) {
          return "";
        }
        var sItemNo = String(sValue);
        var iItemNo = parseInt(sItemNo, 10);

        if (isNaN(iItemNo) || iItemNo === 0) {
          return "";
        }
        return String(iItemNo);
      },

      /**
       * Converts SAP string value to boolean for CheckBox
       * @param {string} sValue - String value ("X" = true, "" or null = false)
       * @returns {boolean} Boolean value
       */
      stringToBoolean: function (sValue) {
        return sValue === "X" || sValue === "x";
      },

      /**
       * Gets the display text for a ComboBox value (Key - Value format)
       * @param {string} sKey - The selected key
       * @param {Array} aList - The list of items
       * @returns {string} Formatted text "Key - Value" or just Key if not found
       */
      getComboBoxText: function (sKey, aList) {
        if (!sKey || !aList || !Array.isArray(aList)) {
          return sKey || "";
        }

        var oItem = aList.find(function (item) {
          return item.Key === sKey;
        });

        if (oItem && oItem.Value) {
          return sKey + " - " + oItem.Value;
        }

        return sKey || "";
      },
    };
  }
);
