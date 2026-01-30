sap.ui.define(
  [
    "sap/ui/core/UIComponent",
    "sap/ui/Device",
    "./model/models",
    "./controller/ListSelector",
    "./controller/ErrorHandler",
  ],
  function (UIComponent, Device, models, ListSelector, ErrorHandler) {
    "use strict";

    return UIComponent.extend("com.borusan.ascSpQuotation.Component", {
      metadata: {
        manifest: "json",
      },

      /**
       * The component is initialized by UI5 automatically during the startup of the app and calls the init method once.
       * In this method, the device models are set and the router is initialized.
       * @public
       * @override
       */
      init: function () {
        this.oListSelector = new ListSelector();
        this._oErrorHandler = new ErrorHandler(this);

        // Flag to prevent ErrorHandler from showing duplicate error messages
        // when the application already handles the error with its own message
        this._bErrorHandled = false;

        // set the device model
        this.setModel(models.createDeviceModel(), "device");

        // Get process type from URL parameter
        var sScreenId = this._getUrlParameter("screenId");

        // Default to SP_QUOTATION if not provided (e.g. standard Fiori Tile without params)
        if (!sScreenId) {
          sScreenId = "SP_QUOTATION";
        }

        var oScreenIdModel = new sap.ui.model.json.JSONModel({
          screenId: sScreenId
        });
        this.setModel(oScreenIdModel, "screenIdModel");

        // call the base component's init function and create the App view
        UIComponent.prototype.init.apply(this, arguments);

        // create the views based on the url/hash
        this.getRouter().initialize();
      },

      /**
       * Reads URL parameter from multiple sources:
       * 1. FLP startup parameters (for Fiori Launchpad)
       * 2. Hash parameters (for FLP URLs like #app?type=Y103)
       * 3. Query string parameters (for local development)
       * @param {string} sParam - Parameter name to read
       * @returns {string} Parameter value or null
       * @private
       */
      _getUrlParameter: function (sParam) {
        var sValue = null;

        // 1. Try FLP startup parameters first (most reliable for FLP)
        try {
          var oComponentData = this.getComponentData();
          if (oComponentData && oComponentData.startupParameters && oComponentData.startupParameters[sParam]) {
            sValue = oComponentData.startupParameters[sParam][0];
            if (sValue) {
              return sValue;
            }
          }
        } catch (e) {
          // Component data not available, continue to other methods
        }

        // 2. Try hash parameters (for FLP URLs like #ZASC_SPQUOTATIONS-create?type=Y103)
        var sHash = window.location.hash;
        if (sHash && sHash.indexOf("?") !== -1) {
          var sHashParams = sHash.substring(sHash.indexOf("?") + 1);
          var aParams = sHashParams.split("&");
          for (var i = 0; i < aParams.length; i++) {
            var aPair = aParams[i].split("=");
            if (aPair[0] === sParam) {
              sValue = decodeURIComponent(aPair[1] || "");
              if (sValue) {
                return sValue;
              }
            }
          }
        }

        // 3. Try normal query string (for local development)
        try {
          var oUrl = new URL(window.location.href);
          sValue = oUrl.searchParams.get(sParam);
          if (sValue) {
            return sValue;
          }
        } catch (e) {
          // URL parsing failed
        }

        return null;
      },

      /**
       * The component is destroyed by UI5 automatically.
       * In this method, the ListSelector and ErrorHandler are destroyed.
       * @public
       * @override
       */
      destroy: function () {
        this.oListSelector.destroy();
        this._oErrorHandler.destroy();
        // call the base component's destroy function
        UIComponent.prototype.destroy.apply(this, arguments);
      },

      /**
       * This method can be called to determine whether the sapUiSizeCompact or sapUiSizeCozy
       * design mode class should be set, which influences the size appearance of some controls.
       * @public
       * @return {string} css class, either 'sapUiSizeCompact' or 'sapUiSizeCozy' - or an empty string if no css class should be set
       */
      getContentDensityClass: function () {
        if (this._sContentDensityClass === undefined) {
          // check whether FLP has already set the content density class; do nothing in this case
          // eslint-disable-next-line sap-no-proprietary-browser-api
          if (
            document.body.classList.contains("sapUiSizeCozy") ||
            document.body.classList.contains("sapUiSizeCompact")
          ) {
            this._sContentDensityClass = "sapUiSizeCompact";
          } else {
            // Always apply "compact" mode for consistent appearance
            this._sContentDensityClass = "sapUiSizeCompact";
          }
        }
        return this._sContentDensityClass;
      },
    });
  }
);
