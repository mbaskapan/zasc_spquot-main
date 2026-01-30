sap.ui.define(
  [
    "./BaseController",
    "sap/ui/model/json/JSONModel",
    "sap/ui/model/Filter",
    "sap/ui/model/Sorter",
    "sap/ui/model/FilterOperator",
    "sap/m/GroupHeaderListItem",
    "sap/ui/Device",
    "sap/ui/core/Fragment",
    "../model/formatter",
    "sap/ui/export/Spreadsheet"
  ],
  function (
    BaseController,
    JSONModel,
    Filter,
    Sorter,
    FilterOperator,
    GroupHeaderListItem,
    Device,
    Fragment,
    formatter,
    Spreadsheet
  ) {
    "use strict";

    return BaseController.extend("com.borusan.ascSpQuotation.controller.List", {
      formatter: formatter,

      /* =========================================================== */
      /* lifecycle methods                                           */
      /* =========================================================== */

      /**
       * Called when the list controller is instantiated. It sets up the event handling for the list/detail communication and other lifecycle tasks.
       * @public
       */
      onInit: function () {
        // Control state model
        var oList = this.byId("list"),
          oViewModel = this._createViewModel(),
          // Put down list's original value for busy indicator delay,
          // so it can be restored later on. Busy handling on the list is
          // taken care of by the list itself.
          iOriginalBusyDelay = oList.getBusyIndicatorDelay();

        //Bayilerde new butonu gözükmesin
        var oUserConfigModel = new JSONModel();
        this.setModel(oUserConfigModel, "UserConfig");

        this._loadUserConfig(); // OData çağrısı

        // Initialize filter model for SoldToParty filter
        var oFilterModel = new JSONModel({
          SoldToPartnerName: "",
          SoldToPartner: "",
          DealerId: ""
        });
        this.setModel(oFilterModel, "filterModel");

        // Initialize SoldToParty suggest model
        var oSuggestModel = new JSONModel([]);
        this.setModel(oSuggestModel, "filterSoldToPartySuggest");

        this._oGroupFunctions = {
          NetValue: function (oContext) {
            var iNumber = oContext.getProperty("NetValue"),
              key,
              text;
            if (iNumber <= 20) {
              key = "LE20";
              text = this.getResourceBundle().getText("listGroup1Header1");
            } else {
              key = "GT20";
              text = this.getResourceBundle().getText("listGroup1Header2");
            }
            return {
              key: key,
              text: text,
            };
          }.bind(this),
        };

        this._oList = oList;
        // keeps the filter and search state
        this._oListFilterState = {
          aFilter: [],
          aSearch: [],
          aScreenId: [] // Dedicated array for ScreenId filter
        };

        // Initialize ScreenId filter
        var sScreenId = this.getOwnerComponent().getModel("screenIdModel").getProperty("/screenId");
        if (sScreenId) {
          this._oListFilterState.aScreenId = [new Filter("ScreenId", FilterOperator.EQ, sScreenId)];
        }

        this.setModel(oViewModel, "listView");
        // Make sure, busy indication is showing immediately so there is no
        // break after the busy indication for loading the view's meta data is
        // ended (see promise 'oWhenMetadataIsLoaded' in AppController)
        oList.attachEventOnce("updateFinished", function () {
          // Restore original busy indicator delay for the list
          oViewModel.setProperty("/delay", iOriginalBusyDelay);
        });

        this.getView().addEventDelegate({
          onBeforeFirstShow: function () {
            this.getOwnerComponent().oListSelector.setBoundMasterList(oList);
          }.bind(this),
        });

        // Store binding info for later use
        this._oListBindingInfo = oList.getBindingInfo("items");

        // Load PROCESS_TYPE values for filter - list binding will happen in the callback
        // Status list will be loaded after process types are loaded
        this._loadProcessTypes(sScreenId);

        this.getRouter()
          .getRoute("list")
          .attachPatternMatched(this._onMasterMatched, this);
        this.getRouter()
          .getRoute("new_document")
          .attachPatternMatched(this._onNewDocumentMatched, this);
        this.getRouter().attachBypassed(this.onBypassed, this);
      },

      /* =========================================================== */
      /* event handlers                                              */
      /* =========================================================== */

      /**
       * After list data is available, this handler method updates the
       * list counter
       * @param {sap.ui.base.Event} oEvent the update finished event
       * @public
       */
      onUpdateFinished: function (oEvent) {
        // update the list object counter after new data is loaded
        this._updateListItemCount(oEvent.getParameter("total"));
      },

      /**
       * Event handler for the list search field. Applies current
       * filter value and triggers a new search. If the search field's
       * 'refresh' button has been pressed, no new search is triggered
       * and the list binding is refresh instead.
       * @param {sap.ui.base.Event} oEvent the search event
       * @public
       */
      onSearch: function (oEvent) {
        if (oEvent.getParameters().refreshButtonPressed) {
          // Search field's 'refresh' button has been pressed.
          // This is visible if you select any list item.
          // In this case no new search is triggered, we only
          // refresh the list binding.
          this.onRefresh();
          return;
        }

        var sQuery = oEvent.getParameter("query");

        if (sQuery) {
          this._oListFilterState.aSearch = [
            new Filter("ObjectId", FilterOperator.Contains, sQuery),
          ];
        } else {
          this._oListFilterState.aSearch = [];
        }
        this._applyFilterSearch();
      },

      onFilterBarSearch: function () {
        var aFilters = [],
          oObjectIdField = this.byId("filterObjectId"),
          oProcessTypeField = this.byId("filterProcessType"),
          oSoldToPartyField = this.byId("filterSoldToParty"),
          oUserStatusField = this.byId("filterUserStatus"),
          oCreatedByField = this.byId("filterCreatedBy"),
          oValidFromField = this.byId("filterValidFrom");

        // Object ID filter
        if (oObjectIdField && oObjectIdField.getValue()) {
          aFilters.push(
            new Filter(
              "ObjectId",
              FilterOperator.Contains,
              oObjectIdField.getValue()
            )
          );
        }

        // Process Type multi-select filter
        if (oProcessTypeField && oProcessTypeField.getSelectedKeys().length > 0) {
          var aSelectedKeys = oProcessTypeField.getSelectedKeys();
          var aProcessTypeFilters = aSelectedKeys.map(function (sKey) {
            return new Filter("ProcessType", FilterOperator.EQ, sKey);
          });
          // Combine with OR logic
          if (aProcessTypeFilters.length > 0) {
            aFilters.push(new Filter({
              filters: aProcessTypeFilters,
              and: false
            }));
          }
        }

        // Sold-to Party filter - use selected Partner ID from filterModel
        var oFilterModel = this.getModel("filterModel");
        var sSoldToPartner = oFilterModel ? oFilterModel.getProperty("/SoldToPartner") : "";

        if (sSoldToPartner) {
          aFilters.push(
            new Filter(
              "SoldToPartyList",
              FilterOperator.EQ,
              sSoldToPartner
            )
          );
        }

        // User Status single select filter - filter by selected key
        if (oUserStatusField && oUserStatusField.getSelectedKey && oUserStatusField.getSelectedKey()) {
          var sSelectedStatusKey = oUserStatusField.getSelectedKey();
          if (sSelectedStatusKey) {
            aFilters.push(
              new Filter("Concatstatuser", FilterOperator.EQ, sSelectedStatusKey)
            );
          }
        }

        // Created By filter
        if (oCreatedByField && oCreatedByField.getValue()) {
          aFilters.push(
            new Filter(
              "CreatedBy",
              FilterOperator.Contains,
              oCreatedByField.getValue()
            )
          );
        }

        // Geçerlilik Aralığı (ValidFrom) date range filter
        if (oValidFromField && oValidFromField.getDateValue()) {
          var beginDate = oValidFromField.getDateValue();
          var endDate = oValidFromField.getSecondDateValue();

          // UTC formatına çevir
          beginDate = beginDate ? new Date(Date.UTC(beginDate.getFullYear(), beginDate.getMonth(), beginDate.getDate(), 0, 0, 0)) : null;
          endDate = endDate ? new Date(Date.UTC(endDate.getFullYear(), endDate.getMonth(), endDate.getDate(), 0, 0, 0)) : null;

          if (beginDate || endDate) {
            aFilters.push(new Filter("ValidFrom", FilterOperator.BT, beginDate, endDate));
          }
        }

        this._oListFilterState.aFilter = aFilters;
        this._applyFilterSearch();
      },

      /**
       * Event handler for Process Type filter change
       * Reloads status list based on selected process types and triggers search
       */
      onProcessTypeFilterChange: function () {
        var sScreenId = this.getOwnerComponent().getModel("screenIdModel").getProperty("/screenId");
        var oProcessTypeField = this.byId("filterProcessType");
        var aSelectedProcessTypes = oProcessTypeField ? oProcessTypeField.getSelectedKeys() : [];

        // Clear current status selection (ComboBox uses setSelectedKey)
        var oUserStatusField = this.byId("filterUserStatus");
        if (oUserStatusField && oUserStatusField.setSelectedKey) {
          oUserStatusField.setSelectedKey("");
        }

        // Reload status list with new process types
        this._loadStatusList(sScreenId, aSelectedProcessTypes);

        // Trigger filter bar search
        this.fireFilterBarSearch();
      },

      fireFilterBarSearch: function () {
        var oFilterBar = this.byId("idFilterBar");
        if (oFilterBar) {
          var aSelectionSet = oFilterBar
            .getFilterItems()
            .map(function (oItem) {
              return oItem.getControl && oItem.getControl();
            })
            .filter(Boolean);

          oFilterBar.fireSearch({ selectionSet: aSelectionSet });
        }
      },

      onFilterBarClear: function () {
        var oFilterBar = this.byId("idFilterBar");
        if (oFilterBar) {
          oFilterBar.getFilterItems().forEach(function (oItem) {
            var oControl = oItem.getControl && oItem.getControl();
            if (!oControl) {
              return;
            }

            if (oControl.setValue) {
              oControl.setValue("");
            }
            if (oControl.setSelectedKey) {
              oControl.setSelectedKey("");
            }
            if (oControl.setSelectedKeys) {
              oControl.setSelectedKeys([]);
            }
            if (oControl.setDateValue) {
              oControl.setDateValue(null);
            }
            if (oControl.setSecondDateValue) {
              oControl.setSecondDateValue(null);
            }
          });
        }

        // Clear filterModel for SoldToParty
        var oFilterModel = this.getModel("filterModel");
        if (oFilterModel) {
          oFilterModel.setProperty("/SoldToPartnerName", "");
          oFilterModel.setProperty("/SoldToPartner", "");
        }

        this._oListFilterState.aSearch = [];
        this._oListFilterState.aFilter = [];
        this._applyFilterSearch();
      },

      /**
       * Event handler for refresh event. Keeps filter, sort
       * and group settings and refreshes the list binding.
       * @public
       */
      onRefresh: function () {
        this._oList.getBinding("items").refresh();
      },

      /**
       * Event handler for the filter, sort and group buttons to open the ViewSettingsDialog.
       * @param {sap.ui.base.Event} oEvent the button press event
       * @public
       */
      onOpenViewSettings: function (oEvent) {
        var sDialogTab = "filter";
        if (oEvent.getSource() instanceof sap.m.Button) {
          var sButtonId = oEvent.getSource().getId();
          if (sButtonId.match("sort")) {
            sDialogTab = "sort";
          } else if (sButtonId.match("group")) {
            sDialogTab = "group";
          }
        }
        // load asynchronous XML fragment
        if (!this.byId("viewSettingsDialog")) {
          Fragment.load({
            id: this.getView().getId(),
            name: "com.borusan.ascSpQuotation.view.ViewSettingsDialog",
            controller: this,
          }).then(
            function (oDialog) {
              // connect dialog to the root view of this component (models, lifecycle)
              this.getView().addDependent(oDialog);
              oDialog.addStyleClass(
                this.getOwnerComponent().getContentDensityClass()
              );
              oDialog.open(sDialogTab);
            }.bind(this)
          );
        } else {
          this.byId("viewSettingsDialog").open(sDialogTab);
        }
      },

      /**
       * Event handler called when ViewSettingsDialog has been confirmed, i.e.
       * has been closed with 'OK'. In the case, the currently chosen filters, sorters or groupers
       * are applied to the list, which can also mean that they
       * are removed from the list, in case they are
       * removed in the ViewSettingsDialog.
       * @param {sap.ui.base.Event} oEvent the confirm event
       * @public
       */
      onConfirmViewSettingsDialog: function (oEvent) {
        var aFilterItems = oEvent.getParameters().filterItems,
          aFilters = [],
          aCaptions = [];

        // update filter state:
        // combine the filter array and the filter string
        aFilterItems.forEach(function (oItem) {
          switch (oItem.getKey()) {
            case "Filter1":
              aFilters.push(new Filter("NetValue", FilterOperator.LE, 100));
              break;
            case "Filter2":
              aFilters.push(new Filter("NetValue", FilterOperator.GT, 100));
              break;
            default:
              break;
          }
          aCaptions.push(oItem.getText());
        });

        this._oListFilterState.aFilter = aFilters;
        this._updateFilterBar(aCaptions.join(", "));
        this._applyFilterSearch();
        this._applySortGroup(oEvent);
      },

      /**
       * Apply the chosen sorter and grouper to the list
       * @param {sap.ui.base.Event} oEvent the confirm event
       * @private
       */
      _applySortGroup: function (oEvent) {
        var mParams = oEvent.getParameters(),
          sPath,
          bDescending,
          aSorters = [];

        // apply sorter to binding
        // (grouping comes before sorting)
        if (mParams.groupItem) {
          sPath = mParams.groupItem.getKey();
          bDescending = mParams.groupDescending;
          var vGroup = this._oGroupFunctions[sPath];
          aSorters.push(new Sorter(sPath, bDescending, vGroup));
        }

        sPath = mParams.sortItem.getKey();
        bDescending = mParams.sortDescending;
        aSorters.push(new Sorter(sPath, bDescending));
        this._oList.getBinding("items").sort(aSorters);
      },

      _onNewDocumentMatched: function () {
        this._isNewDocument = true;
      },

      /**
       * Event handler for the list selection event
       * @param {sap.ui.base.Event} oEvent the list selectionChange event
       * @public
       */
      onSelectionChange: function (oEvent) {
        var oList = oEvent.getSource(),
          bSelected = oEvent.getParameter("selected");

        // skip navigation when deselecting an item in multi selection mode
        if (!(oList.getMode() === "MultiSelect" && !bSelected)) {
          // get the list item, either from the listItem parameter or from the event's source itself (will depend on the device-dependent mode).
          var oSelectedItem =
            oEvent.getParameter("listItem") || oEvent.getSource();
          if (this._isNewDocument) {
            var that = this;
            sap.m.MessageBox.confirm(
              "Yaptığınız değişiklikler kaybolabilir. Devam etmek istiyor musunuz?",
              {
                title: "Onay",
                actions: [
                  sap.m.MessageBox.Action.OK,
                  sap.m.MessageBox.Action.CANCEL,
                ],
                onClose: function (oAction) {
                  if (oAction === sap.m.MessageBox.Action.OK) {
                    that.getModel("appView").setProperty("/detailBusy", true);
                    // OK seçilirse, seçimi işle
                    that._showDetail(oSelectedItem);
                    that._isNewDocument = false; // Artık yeni bir doküman yok, flagi sıfırla
                  }
                },
              }
            );
          } else {
            // Eğer yeni doküman oluşturulmadıysa, direkt seçimi işle
            this.getModel("appView").setProperty("/detailBusy", true);
            this._showDetail(
              oEvent.getParameter("listItem") || oEvent.getSource()
            );
          }
        }
      },

      /**
       * Event handler for the bypassed event, which is fired when no routing pattern matched.
       * If there was an object selected in the list, that selection is removed.
       * @public
       */
      onBypassed: function () {
        this._oList.removeSelections(true);
      },

      /**
       * Used to create GroupHeaders with non-capitalized caption.
       * These headers are inserted into the list to
       * group the list's items.
       * @param {Object} oGroup group whose text is to be displayed
       * @public
       * @returns {sap.m.GroupHeaderListItem} group header with non-capitalized caption.
       */
      createGroupHeader: function (oGroup) {
        return new GroupHeaderListItem({
          title: oGroup.text,
          upperCase: false,
        });
      },

      /**
       * Event handler for navigating back.
       * We navigate back in the browser history
       * @public
       */
      onNavBack: function () {
        // eslint-disable-next-line sap-no-history-manipulation
        history.go(-1);
      },

      /* =========================================================== */
      /* begin: internal methods                                     */
      /* =========================================================== */

      _createViewModel: function () {
        var sScreenId = this.getOwnerComponent().getModel("screenIdModel").getProperty("/screenId");
        var oBundle = this.getResourceBundle();

        // Get process type specific texts or fallback to default
        var sTitleKey = "listTitleCount_" + sScreenId;
        var sNoDataKey = "listListNoDataText_" + sScreenId;
        var sNewButtonKey = "quotationViewButtonNew_" + sScreenId;

        var sTitle = oBundle.getText(sTitleKey, [0]);
        var sNoDataText = oBundle.getText(sNoDataKey);
        var sNewButtonText = oBundle.getText(sNewButtonKey);

        // Fallback to default if specific text doesn't exist
        if (sTitle === sTitleKey) {
          sTitle = oBundle.getText("listTitleCount", [0]);
        }
        if (sNoDataText === sNoDataKey) {
          sNoDataText = oBundle.getText("listListNoDataText");
        }
        if (sNewButtonText === sNewButtonKey) {
          sNewButtonText = oBundle.getText("quotationViewButtonNew");
        }

        return new JSONModel({
          isFilterBarVisible: false,
          filterBarLabel: "",
          delay: 0,
          title: sTitle,
          noDataText: sNoDataText,
          newButtonText: sNewButtonText,
          sortBy: "ObjectId",
          groupBy: "None",
          screenId: sScreenId
        });
      },

      _onMasterMatched: function () {
        //Set the layout property of the FCL control to 'OneColumn'
        this.getModel("appView").setProperty("/layout", "OneColumn");
        this._isNewDocument = false;
      },

      /**
       * Shows the selected item on the detail page
       * On phones a additional history entry is created
       * @param {sap.m.ObjectListItem} oItem selected Item
       * @private
       */
      _showDetail: function (oItem) {
        var bReplace = !Device.system.phone;
        // set the layout property of FCL control to show two columns
        this.getModel("appView").setProperty(
          "/layout",
          "TwoColumnsMidExpanded"
        );
        this.getRouter().navTo(
          "object",
          {
            objectId: oItem.getBindingContext().getProperty("Guid")
          },
          bReplace
        );
      },

      showNewDocument: function () {
        var that = this;

        // Get filtered process types from the model (only CREATE_ALLOWED=true for new document)
        var oProcessTypeModel = this.getModel("processTypeCreationModel");
        var aProcessTypes = oProcessTypeModel ? oProcessTypeModel.getData() : [];

        if (!aProcessTypes || aProcessTypes.length === 0) {
          sap.m.MessageToast.show("İşlem türü bulunamadı");
          return;
        }

        // If only one process type, auto-select and proceed to dealer selection
        if (aProcessTypes.length === 1) {
          this._sSelectedProcessType = aProcessTypes[0].Key;
          this._sSelectedProcessTypeName = aProcessTypes[0].Value;
          this._proceedToDealerSelection();
          return;
        }

        // Multiple process types - show selection dialog
        if (!this._pProcessTypeDialog) {
          this._pProcessTypeDialog = Fragment.load({
            id: this.getView().getId(),
            name: "com.borusan.ascSpQuotation.view.ProcessTypeSelectionDialog",
            controller: this
          }).then(function (oDialog) {
            that.getView().addDependent(oDialog);
            return oDialog;
          });
        }
        this._pProcessTypeDialog.then(function (oDialog) {
          // Set ProcessTypes model for the dialog
          oDialog.setModel(new JSONModel(aProcessTypes), "ProcessTypes");
          oDialog.open();
        });
      },

      /**
       * Process Type seçildiğinde
       */
      onProcessTypeItemPress: function (oEvent) {
        var oSelectedItem = oEvent.getParameter("listItem");

        if (!oSelectedItem) {
          return;
        }

        var oSelectedData = oSelectedItem.getBindingContext("ProcessTypes").getObject();

        this._sSelectedProcessType = oSelectedData.Key;
        this._sSelectedProcessTypeName = oSelectedData.Value;

        this.byId("processTypeSelectionDialog").close();

        // Proceed to dealer selection
        this._proceedToDealerSelection();
      },

      /**
       * Process Type dialog iptal
       */
      onProcessTypeCancel: function () {
        this.byId("processTypeSelectionDialog").close();
      },

      /**
       * Bayi seçim adımına geç
       * @private
       */
      _proceedToDealerSelection: function () {
        var that = this;
        var sProcessType = this._sSelectedProcessType;

        this._getDealerList(sProcessType).then(function (aDealers) {
          // Tek kayıt varsa otomatik seç ve org seçimine devam et
          if (aDealers && aDealers.length === 1) {
            var oSingleDealer = aDealers[0];
            that._sSelectedDealerId = oSingleDealer.Key;
            that._sSelectedDealerName = oSingleDealer.Value;
            that._proceedToOrgSelection();
            return;
          }

          // Birden fazla kayıt varsa dialog aç
          if (!that._pDealerDialog) {
            that._pDealerDialog = Fragment.load({
              id: that.getView().getId(),
              name: "com.borusan.ascSpQuotation.view.DealerSelectionDialog",
              controller: that
            }).then(function (oDialog) {
              that.getView().addDependent(oDialog);
              return oDialog;
            });
          }
          that._pDealerDialog.then(function (oDialog) {
            oDialog.open();
          });
        });
      },

      onDealerConfirm: function () {
        var oTable = this.byId("dealerTable");
        var oSelectedItem = oTable.getSelectedItem();
        if (!oSelectedItem) {
          sap.m.MessageToast.show(this.getResourceBundle().getText("selectRecord"));
          return;
        }
        var sDealerId = oSelectedItem.getCells()[0].getText();
        this._sSelectedDealerId = sDealerId;

        this.byId("dealerSelectionDialog").close();

        var sDealerName = oSelectedItem.getBindingContext("Dealers").getObject().Value;
        this._sSelectedDealerName = sDealerName;

        this._proceedToOrgSelection();
      },

      onDealerCancel: function () {
        this.byId("dealerSelectionDialog").close();
      },

      /**
       * Organizasyon seçim adımına geç - ortak metod
       * @private
       */
      _proceedToOrgSelection: function () {
        var that = this;
        var sScreenId = this.getOwnerComponent().getModel("screenIdModel").getProperty("/screenId") || null;
        var sDealerId = this._sSelectedDealerId;
        var sProcessType = this._sSelectedProcessType;

        this._getOrgList(sScreenId, sDealerId, sProcessType).then(function (aOrgs) {
          // Tek kayıt varsa otomatik seç ve devam et
          if (aOrgs && aOrgs.length === 1) {
            var oSingleOrg = aOrgs[0];
            that._navigateToNewDocument(oSingleOrg);
            return;
          }

          // Birden fazla kayıt varsa dialog aç
          if (!that._pOrgDialog) {
            that._pOrgDialog = Fragment.load({
              id: that.getView().getId(),
              name: "com.borusan.ascSpQuotation.fragments.OrgSelectionDialog",
              controller: that
            }).then(function (oDialog) {
              that.getView().addDependent(oDialog);
              return oDialog;
            });
          }
          that._pOrgDialog.then(function (oDialog) {
            oDialog.open();
          });
        });
      },

      onOrgItemPress: function (oEvent) {
        var oSelectedItem = oEvent.getParameter("listItem");

        if (!oSelectedItem) {
          return;
        }

        var oSelectedData = oSelectedItem.getBindingContext("Organisations").getObject();

        this.byId("orgSelectionDialog").close();

        this._navigateToNewDocument(oSelectedData);
      },

      /**
       * Yeni belge oluşturma ekranına yönlendir - ortak metod
       * @param {Object} oOrgData - Seçilen organizasyon verisi
       * @private
       */
      _navigateToNewDocument: function (oOrgData) {
        var bReplace = !Device.system.phone;
        this.getModel("appView").setProperty(
          "/layout",
          "TwoColumnsMidExpanded"
        );

        // Get ScreenId from model
        var sScreenId = this.getOwnerComponent().getModel("screenIdModel").getProperty("/screenId") || null;

        // Pass selected values as query parameters to persist on refresh
        this.getRouter().navTo("new_document", {
          query: {
            ProcessType: this._sSelectedProcessType,
            ProcessTypeName: this._sSelectedProcessTypeName,
            DealerId: this._sSelectedDealerId,
            DealerName: this._sSelectedDealerName,
            ScreenId: sScreenId,
            SalesOrg: oOrgData.SalesOrg,
            SalesOrgText: oOrgData.SalesOrgText,
            SalesOffice: oOrgData.SalesOffice,
            SalesOfficeText: oOrgData.SalesOfficeText,
            SalesOrgResp: oOrgData.SalesOrgResp,
            SalesOrgRespText: oOrgData.SalesOrgRespText,
            DistributionChannel: oOrgData.DisChannel,
            DisChannelText: oOrgData.DisChannelText,
            Division: oOrgData.Division,
            DivisionText: oOrgData.DivisionText
          }
        }, bReplace);
      },

      onOrgSearch: function (oEvent) {
        var sValue = oEvent.getParameter("newValue");
        var oFilter = new Filter([
          new Filter("SalesOrgText", FilterOperator.Contains, sValue),
          new Filter("SalesOfficeText", FilterOperator.Contains, sValue),
          new Filter("SalesOrgRespText", FilterOperator.Contains, sValue),
          new Filter("DisChannelText", FilterOperator.Contains, sValue),
          new Filter("DivisionText", FilterOperator.Contains, sValue)
        ], false); // OR filter

        var oTable = this.byId("orgTable") || sap.ui.getCore().byId("orgTable");
        if (oTable) {
          var oBinding = oTable.getBinding("items");
          oBinding.filter([oFilter]);
        }
      },

      onOrgCancel: function () {
        this.byId("orgSelectionDialog").close();
      },

      _getOrgList: function (sScreenId, sDealerId, sProcessType) {
        var oDataModel = this.getOwnerComponent().getModel(),
          aReadFilters = [],
          that = this;

        return new Promise(function (resolve, reject) {
          var GeneralFilters = [
            new Filter("ZZFLD000093", FilterOperator.EQ, sDealerId) // Dealer filter added
          ];

          // Add SCREEN_ID filter if provided
          if (sScreenId) {
            GeneralFilters.push(new Filter("SCREEN_ID", FilterOperator.EQ, sScreenId));
          }

          // Add PROCESS_TYPE filter if provided
          if (sProcessType) {
            GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
          }

          var oInputJSON = {
            generalFilter: GeneralFilters,
            fieldNames: [
              {
                name: "ORGMAN", // Requesting ORGMAN data
              },
            ],
          };

          aReadFilters.push(
            new Filter(
              "Input",
              FilterOperator.EQ,
              JSON.stringify(oInputJSON)
            )
          );

          sap.ui.core.BusyIndicator.show();

          oDataModel.read("/GenericVHSet", {
            filters: aReadFilters,
            success: function (oData) {
              sap.ui.core.BusyIndicator.hide();
              try {
                if (oData.results && oData.results.length > 0) {
                  var sOutput = oData.results[0].Output;
                  var oParsed = JSON.parse(sOutput);
                  var aOrgs = oParsed.ORGMAN; // Parsing ORGMAN array

                  var oOrgModel = new JSONModel(aOrgs);
                  that.setModel(oOrgModel, "Organisations");
                  resolve(aOrgs);
                } else {
                  resolve([]);
                }
              } catch (e) {
                console.error("JSON Parse Error: ", e);
                resolve([]);
              }
            },
            error: function (oError) {
              sap.ui.core.BusyIndicator.hide();
              reject(oError);
            },
          });
        });
      },

      /**
       * Bayi listesini getir
       * @param {string} sProcessType - Process Type
       * @returns {Promise} Bayi listesi
       * @private
       */
      _getDealerList: function (sProcessType) {
        var oDataModel = this.getOwnerComponent().getModel(),
          aReadFilters = [],
          that = this;

        return new Promise(function (resolve, reject) {
          var GeneralFilters = [];

          if (sProcessType) {
            GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
          }

          var oInputJSON = {
            generalFilter: GeneralFilters,
            fieldNames: [
              {
                name: "DEALER_ID",
              },
            ],
          };

          aReadFilters.push(
            new Filter(
              "Input",
              FilterOperator.EQ,
              JSON.stringify(oInputJSON)
            )
          );

          sap.ui.core.BusyIndicator.show();

          oDataModel.read("/GenericVHSet", {
            filters: aReadFilters,
            success: function (oData) {
              sap.ui.core.BusyIndicator.hide();
              try {
                if (oData.results && oData.results.length > 0) {
                  var sOutput = oData.results[0].Output;
                  var oParsed = JSON.parse(sOutput);
                  var aDealers = oParsed.DEALER_ID;

                  var oDealerModel = new JSONModel(aDealers);
                  that.setModel(oDealerModel, "Dealers");
                  resolve(aDealers);
                } else {
                  resolve([]);
                }
              } catch (e) {
                console.error("JSON Parse Error: ", e);
                resolve([]);
              }
            },
            error: function (oError) {
              sap.ui.core.BusyIndicator.hide();
              reject(oError);
            },
          });
        });
      },

      /**
       * Load PROCESS_TYPE values from GenericVH
       * @param {string} sScreenId - Screen ID to filter process types
       * @private
       */
      _loadProcessTypes: function (sScreenId) {
        var oDataModel = this.getOwnerComponent().getModel(),
          aReadFilters = [],
          that = this;

        var GeneralFilters = [];

        if (sScreenId) {
          GeneralFilters.push(new Filter("SCREEN_ID", FilterOperator.EQ, sScreenId));
        }

        var oInputJSON = {
          generalFilter: GeneralFilters,
          fieldNames: [
            {
              name: "PROCESS_TYPE",
            },
          ],
        };

        aReadFilters.push(
          new Filter(
            "Input",
            FilterOperator.EQ,
            JSON.stringify(oInputJSON)
          )
        );

        oDataModel.read("/GenericVHSet", {
          filters: aReadFilters,
          success: function (oData) {
            try {
              if (oData.results && oData.results.length > 0) {
                var sOutput = oData.results[0].Output;
                var oParsed = JSON.parse(sOutput);
                var aAllProcessTypes = oParsed.PROCESS_TYPE || [];

                // Filter only CREATE_ALLOWED = true items (Also include Z101 as requested)
                // Filter Bar receives ALL types (including Z101)
                // New Document Dialog receives ONLY CreateAllowed=true items

                var aFilterBarProcessTypes = aAllProcessTypes.filter(function (oItem) {
                  // user requested Z101 to be in the list, and presumably Y103 (which has CreateAllowed=true)
                  return oItem.CreateAllowed === true || oItem.Key === "Z101";
                });

                var aCreationProcessTypes = aAllProcessTypes.filter(function (oItem) {
                  return oItem.CreateAllowed === true;
                });

                // Model for Filter Bar
                var oProcessTypeModel = new JSONModel(aFilterBarProcessTypes);
                that.setModel(oProcessTypeModel, "processTypeModel");

                // Model for Creation Dialog
                var oProcessTypeCreationModel = new JSONModel(aCreationProcessTypes);
                that.setModel(oProcessTypeCreationModel, "processTypeCreationModel");

                // Set all filtered items as default selected (for Filter Bar)
                var aDefaultKeys = aFilterBarProcessTypes.map(function (oItem) {
                  return oItem.Key;
                });


                var oProcessTypeField = that.byId("filterProcessType");

                if (oProcessTypeField && aDefaultKeys.length > 0) {
                  oProcessTypeField.setSelectedKeys(aDefaultKeys);

                  // Add Process Type filters to filter state
                  var aProcessTypeFilters = aDefaultKeys.map(function (sKey) {
                    return new Filter("ProcessType", FilterOperator.EQ, sKey);
                  });

                  // Combine with OR logic and add to filter state
                  if (aProcessTypeFilters.length > 0) {
                    var oProcessTypeFilter = new Filter({
                      filters: aProcessTypeFilters,
                      and: false
                    });

                    // Add to filter state
                    that._oListFilterState.aFilter = [oProcessTypeFilter];
                  }
                }
              } else {
                that.setModel(new JSONModel([]), "processTypeModel");
              }

              // Load status list with screen id and selected process types
              var aSelectedProcessTypes = that.byId("filterProcessType") ?
                that.byId("filterProcessType").getSelectedKeys() : [];
              that._loadStatusList(sScreenId, aSelectedProcessTypes);

              // Load dealer list for filter - use first process type if available
              if (aSelectedProcessTypes && aSelectedProcessTypes.length > 0) {
                that._loadDealerForFilter(aSelectedProcessTypes[0]);
              }

              // Now bind the list with all filters ready (ScreenId + ProcessType)
              that._bindListWithFilters();

            } catch (e) {
              console.error("JSON Parse Error: ", e);
              that.setModel(new JSONModel([]), "processTypeModel");
              // Bind list even if there's an error, but only with ScreenId filter
              that._bindListWithFilters();
            }
          },
          error: function (oError) {
            console.error("Error loading process types: ", oError);
            that.setModel(new JSONModel([]), "processTypeModel");
            // Bind list even if there's an error, but only with ScreenId filter
            that._bindListWithFilters();
          },
        });
      },

      /**
       * Load STATUS values from GenericVH for User Status filter
       * @param {string} sScreenId - Screen ID to filter status list
       * @param {Array} aProcessTypes - Array of selected process type keys
       * @private
       */
      _loadStatusList: function (sScreenId, aProcessTypes) {
        var oDataModel = this.getOwnerComponent().getModel(),
          aReadFilters = [],
          that = this;

        var GeneralFilters = [];

        // Add SCREEN_ID filter
        if (sScreenId) {
          GeneralFilters.push(new Filter("SCREEN_ID", FilterOperator.EQ, sScreenId));
        }

        // Add PROCESS_TYPE filters
        if (aProcessTypes && aProcessTypes.length > 0) {
          aProcessTypes.forEach(function (sProcessType) {
            GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
          });
        }

        var oInputJSON = {
          generalFilter: GeneralFilters,
          fieldNames: [
            {
              name: "USER_STATUS",
            },
          ],
        };

        aReadFilters.push(
          new Filter(
            "Input",
            FilterOperator.EQ,
            JSON.stringify(oInputJSON)
          )
        );

        oDataModel.read("/GenericVHSet", {
          filters: aReadFilters,
          success: function (oData) {
            try {
              if (oData.results && oData.results.length > 0) {
                var sOutput = oData.results[0].Output;
                var oParsed = JSON.parse(sOutput);
                var aStatusList = oParsed.USER_STATUS || [];

                // Map to Key/Value format
                var aFormattedStatusList = aStatusList.map(function (oItem) {
                  return {
                    Key: oItem.Key,
                    Value: oItem.Value || oItem.Key
                  };
                });

                var oStatusListModel = new JSONModel(aFormattedStatusList);
                that.setModel(oStatusListModel, "statusListModel");
              } else {
                that.setModel(new JSONModel([]), "statusListModel");
              }
            } catch (e) {
              console.error("JSON Parse Error (Status List): ", e);
              that.setModel(new JSONModel([]), "statusListModel");
            }
          },
          error: function (oError) {
            console.error("Error loading status list: ", oError);
            that.setModel(new JSONModel([]), "statusListModel");
          },
        });
      },

      /**
       * Bind list with all available filters
       * @private
       */
      _bindListWithFilters: function () {
        var oList = this._oList;
        var oBinding = oList.getBinding("items");

        // Combine all filters - flatten arrays properly
        var aAllFilters = [];

        // Add ScreenId filters
        if (this._oListFilterState.aScreenId && this._oListFilterState.aScreenId.length > 0) {
          aAllFilters = aAllFilters.concat(this._oListFilterState.aScreenId);
        }

        // Add Process Type and other filters
        if (this._oListFilterState.aFilter && this._oListFilterState.aFilter.length > 0) {
          aAllFilters = aAllFilters.concat(this._oListFilterState.aFilter);
        }

        // Add search filters
        if (this._oListFilterState.aSearch && this._oListFilterState.aSearch.length > 0) {
          aAllFilters = aAllFilters.concat(this._oListFilterState.aSearch);
        }

        // Apply filters to existing binding and resume if suspended
        if (oBinding) {
          oBinding.filter(aAllFilters, "Application");
          // Resume suspended binding after filters are applied
          if (oBinding.isSuspended()) {
            oBinding.resume();
          }
        }
      },

      /**
       * Sets the item count on the list header
       * @param {integer} iTotalItems the total number of items in the list
       * @private
       */
      _updateListItemCount: function (iTotalItems) {
        var sTitle;
        var sScreenId = this.getModel("listView").getProperty("/screenId");
        var oBundle = this.getResourceBundle();
        // only update the counter if the length is final
        if (this._oList.getBinding("items").isLengthFinal()) {
          // Get process type specific title or fallback to default
          var sTitleKey = "listTitleCount_" + sScreenId;
          sTitle = oBundle.getText(sTitleKey, [iTotalItems]);

          // Fallback to default if specific text doesn't exist
          if (sTitle === sTitleKey) {
            sTitle = oBundle.getText("listTitleCount", [iTotalItems]);
          }
          this.getModel("listView").setProperty("/title", sTitle);
        }
      },

      /**
       * Internal helper method to apply both filter and search state together on the list binding
       * @private
       */
      _applyFilterSearch: function () {
        // Safely get arrays, default to empty array if undefined
        var aSearch = this._oListFilterState.aSearch || [];
        var aFilter = this._oListFilterState.aFilter || [];
        var aScreenId = this._oListFilterState.aScreenId || [];

        // DEBUG: Log raw filter arrays
        console.log("=== DEBUG: Filter Arrays ===");
        console.log("aSearch:", aSearch);
        console.log("aFilter:", aFilter);
        console.log("aScreenId:", aScreenId);

        // Combine and filter out any undefined/null values
        var aFilters = aSearch.concat(aFilter, aScreenId).filter(function (oFilter) {
          return oFilter && oFilter.sPath !== undefined;
        });

        // DEBUG: Log final filters
        console.log("=== DEBUG: Final Filters ===");
        console.log("aFilters count:", aFilters.length);
        aFilters.forEach(function (oFilter, index) {
          console.log("Filter " + index + ":", {
            sPath: oFilter.sPath,
            sOperator: oFilter.sOperator,
            oValue1: oFilter.oValue1,
            oValue2: oFilter.oValue2,
            aFilters: oFilter.aFilters // For nested filters
          });
        });

        var oViewModel = this.getModel("listView");

        this._oList.getBinding("items").filter(aFilters, "Application");
        // changes the noDataText of the list in case there are no filter results
        if (aFilters.length !== 0) {
          oViewModel.setProperty(
            "/noDataText",
            this.getResourceBundle().getText(
              "listListNoDataWithFilterOrSearchText"
            )
          );
        } else if (aSearch.length > 0) {
          // only reset the no data text to default when no new search was triggered
          oViewModel.setProperty(
            "/noDataText",
            this.getResourceBundle().getText("listListNoDataText")
          );
        }
      },

      /**
       * Internal helper method that sets the filter bar visibility property and the label's caption to be shown
       * @param {string} sFilterBarText the selected filter value
       * @private
       */
      _updateFilterBar: function (sFilterBarText) {
        var oViewModel = this.getModel("listView");
        oViewModel.setProperty(
          "/isFilterBarVisible",
          this._oListFilterState.aFilter.length > 0
        );
        oViewModel.setProperty(
          "/filterBarLabel",
          this.getResourceBundle().getText("listFilterBarText", [
            sFilterBarText,
          ])
        );
      },
      _loadUserConfig: function () {
        var oModel = this.getOwnerComponent().getModel();
        var that = this;

        oModel.read("/UserConfigSet('CURRENT')", {
          success: function (oData) {
            that.getModel("UserConfig").setData(oData);

            // Eğer Borusan kullanıcısı ise görünür yap
            /* if (oData.IsBorusanUser === true) {
                that.byId("btnNewDocument").setVisible(true);
              } else {
                that.byId("btnNewDocument").setVisible(false);
              } */
            that.byId("btnNewDocument").setVisible(true);
          },
          error: function () {
            console.log("UserConfig okunamadı");
          },
        });
      },

      /* =========================================================== */
      /* Sold To Partner (Sipariş Veren) Filter Functions           */
      /* =========================================================== */

      /**
       * Handler for Sold To Partner suggestion in filter (Akıllı Arama)
       * @param {sap.ui.base.Event} oEvent - The suggest event
       * @public
       */
      onSoldToPartySuggest: function (oEvent) {
        var sTerm = oEvent.getParameter("suggestValue");
        var that = this;

        // Eğer 3 karakterden az girilmişse listeleme yapma
        if (!sTerm || sTerm.length < 3) {
          var oEmptyModel = new JSONModel([]);
          this.setModel(oEmptyModel, "filterSoldToPartySuggest");
          return;
        }

        // Get selected process types from filter
        var oProcessTypeField = this.byId("filterProcessType");
        var aSelectedProcessTypes = oProcessTypeField ? oProcessTypeField.getSelectedKeys() : [];

        // If no process type selected, use all available process types
        if (!aSelectedProcessTypes || aSelectedProcessTypes.length === 0) {
          var oProcessTypeModel = this.getModel("processTypeModel");
          var aAllProcessTypes = oProcessTypeModel ? oProcessTypeModel.getData() : [];
          aSelectedProcessTypes = aAllProcessTypes.map(function (item) { return item.Key; });
        }

        // Get dealer ID from filterModel
        var oFilterModel = this.getModel("filterModel");
        var sDealerId = oFilterModel ? oFilterModel.getProperty("/DealerId") : "";

        // _fetchSoldToPartnerList fonksiyonunu arama terimi ile çağırıyoruz
        this._fetchSoldToPartnerListForFilter(aSelectedProcessTypes, sDealerId, sTerm).then(function (aSoldToPartners) {
          var oSuggestModel = new JSONModel(aSoldToPartners);
          that.setModel(oSuggestModel, "filterSoldToPartySuggest");
        }).catch(function (oError) {
          console.error("Sipariş Veren suggest hatası: ", oError);
          that.setModel(new JSONModel([]), "filterSoldToPartySuggest");
        });
      },

      /**
       * Handler for Sold To Partner selection from suggestion list
       * @param {sap.ui.base.Event} oEvent - The selection event
       * @public
       */
      onSoldToPartySelect: function (oEvent) {
        var oSelectedItem = oEvent.getParameter("selectedItem");

        if (!oSelectedItem) {
          return;
        }

        var oCtx = oSelectedItem.getBindingContext("filterSoldToPartySuggest");
        var oData = oCtx.getObject();

        // Build full name from Fullname or fallback to Name1
        var sFullName = oData.Fullname ? oData.Fullname : (oData.Name1 || "");

        // Update filterModel with selected partner
        var oFilterModel = this.getModel("filterModel");
        oFilterModel.setProperty("/SoldToPartner", oData.Partner);
        oFilterModel.setProperty("/SoldToPartnerName", sFullName.trim());

        // Trigger filter bar search
        this.fireFilterBarSearch();
      },

      /**
       * Handler for Sold To Party input change (manuel temizleme)
       * @param {sap.ui.base.Event} oEvent - The change event
       * @public
       */
      onSoldToPartyChange: function (oEvent) {
        var sValue = oEvent.getParameter("value");

        // Eğer input boşaltılmışsa filterModel'i temizle
        if (!sValue || sValue.trim() === "") {
          var oFilterModel = this.getModel("filterModel");
          if (oFilterModel) {
            oFilterModel.setProperty("/SoldToPartner", "");
            oFilterModel.setProperty("/SoldToPartnerName", "");
          }
        }
      },

      /**
       * Handler for Sold To Party input submit (Enter tuşu)
       * @param {sap.ui.base.Event} oEvent - The submit event
       * @public
       */
      onSoldToPartySubmit: function (oEvent) {
        var sValue = oEvent.getParameter("value");

        // Eğer input boşsa filterModel'i temizle ve filtrelemeyi tetikle
        if (!sValue || sValue.trim() === "") {
          var oFilterModel = this.getModel("filterModel");
          if (oFilterModel) {
            oFilterModel.setProperty("/SoldToPartner", "");
            oFilterModel.setProperty("/SoldToPartnerName", "");
          }
          // Trigger filter bar search
          this.fireFilterBarSearch();
        }
      },

      /**
       * Fetches Sold To Partner list from GenericVH for filter
       * @param {Array} aProcessTypes - Array of selected process type keys
       * @param {string} sDealerId - Dealer ID
       * @param {string} sSearchQuery - Search query
       * @returns {Promise} Promise resolving to array of partners
       * @private
       */
      _fetchSoldToPartnerListForFilter: function (aProcessTypes, sDealerId, sSearchQuery) {
        var oDataModel = this.getOwnerComponent().getModel(),
          aReadFilters = [],
          that = this;

        return new Promise(function (resolve, reject) {
          var GeneralFilters = [];

          // Add process type filters
          if (aProcessTypes && aProcessTypes.length > 0) {
            aProcessTypes.forEach(function (sProcessType) {
              GeneralFilters.push(new Filter("PROCESS_TYPE", FilterOperator.EQ, sProcessType));
            });
          }

          // Add dealer ID filter if provided
          if (sDealerId) {
            GeneralFilters.push(new Filter("ZZFLD000093", FilterOperator.EQ, sDealerId));
          }

          // Add search query filter if provided
          if (sSearchQuery) {
            GeneralFilters.push(new Filter("SEARCH_QUERY", FilterOperator.Contains, sSearchQuery));
          }

          var oInputJSON = {
            generalFilter: GeneralFilters,
            fieldNames: [
              {
                name: "SOLD_TO_PARTNER",
              },
            ],
          };

          aReadFilters.push(
            new Filter(
              "Input",
              FilterOperator.EQ,
              JSON.stringify(oInputJSON)
            )
          );

          oDataModel.read("/GenericVHSet", {
            filters: aReadFilters,
            success: function (oData) {
              try {
                if (oData.results && oData.results.length > 0) {
                  var sOutput = oData.results[0].Output;
                  var oParsed = JSON.parse(sOutput);
                  var aPartners = oParsed.SOLD_TO_PARTNER || [];
                  // Filter out empty objects (objects with no Partner value)
                  aPartners = aPartners.filter(function (item) {
                    return item && item.Partner;
                  });
                  resolve(aPartners);
                } else {
                  resolve([]);
                }
              } catch (e) {
                console.error("JSON Parse Error (SoldToPartner Filter): ", e);
                resolve([]);
              }
            },
            error: function (oError) {
              console.error("Error fetching SoldToPartner list for filter: ", oError);
              reject(oError);
            },
          });
        });
      },

      /**
       * Load dealer for filter - fetches dealer list and auto-selects if only one dealer
       * @param {string} sProcessType - Process Type
       * @private
       */
      _loadDealerForFilter: function (sProcessType) {
        var that = this;

        this._getDealerList(sProcessType).then(function (aDealers) {
          if (aDealers && aDealers.length > 0) {
            // Dealer varsa (tek veya çok) ilkini seç
            var oDealerModel = that.getModel("filterModel");
            if (oDealerModel) {
              oDealerModel.setProperty("/DealerId", aDealers[0].Key);
              console.log("Auto-selected DealerId for filter:", aDealers[0].Key, "- Total dealers:", aDealers.length);
            }
          }
        }).catch(function (oError) {
          console.error("Error loading dealer for filter: ", oError);
        });
      },

      /**
       * Triggered by the table's 'export' button.
       * Exports the table data to an Excel file.
       * @public
       */
      onExport: function () {
        var oTable = this.byId("list");
        var oBinding = oTable.getBinding("items");
        // Ensure aFilters is an array (clone it to avoid modifying binding directly if needed, or just handle null)
        var aFilters = oBinding.filters ? [].concat(oBinding.filters) : [];
        var that = this;

        sap.ui.core.BusyIndicator.show();

        // ---------------------------------------------------------
        // RESTORED LOGIC: Ensure ProcessType is always present
        // ---------------------------------------------------------
        var fnCheckFilter = function (aCheckFilters) {
          if (!aCheckFilters) return false;
          return aCheckFilters.some(function (oFilter) {
            if (oFilter.sPath === "ProcessType") return true;
            if (oFilter.aFilters) {
              return fnCheckFilter(oFilter.aFilters);
            }
            return false;
          });
        };

        var bHasProcessType = fnCheckFilter(aFilters);

        // If no ProcessType filter found, try to add it from selected keys or model
        if (!bHasProcessType) {
          var oProcessTypeField = this.byId("filterProcessType");
          var aSelectedKeys = oProcessTypeField ? oProcessTypeField.getSelectedKeys() : [];

          if (aSelectedKeys.length > 0) {
            var aProcessTypeFilters = aSelectedKeys.map(function (sKey) {
              return new Filter("ProcessType", FilterOperator.EQ, sKey);
            });
            aFilters.push(new Filter({ filters: aProcessTypeFilters, and: false }));
          } else {
            // Fallback: Add all process types from model (Only if absolutely necessary)
            var oProcessTypeModel = this.getModel("processTypeModel");
            if (oProcessTypeModel) {
              var aAllTypes = oProcessTypeModel.getData();
              if (aAllTypes && aAllTypes.length > 0) {
                var aAllFilters = aAllTypes.map(function (item) {
                  return new Filter("ProcessType", FilterOperator.EQ, item.Key);
                });
                aFilters.push(new Filter({ filters: aAllFilters, and: false }));
              }
            }
          }
        }
        // ---------------------------------------------------------

        // Get data directly from table contexts (like Items export)
        var aCols = this._createColumnConfig();
        var aContexts = oBinding.getContexts();
        var aData = aContexts.map(function (oContext) {
          var oObj = Object.assign({}, oContext.getObject());

          // Fix CreatedAt (Decimal yyyyMMddHHmmss -> Date)
          if (oObj.CreatedAt) {
            var sCreated = String(oObj.CreatedAt);
            if (sCreated.length >= 8) {
              var y = parseInt(sCreated.substring(0, 4), 10);
              var m = parseInt(sCreated.substring(4, 6), 10) - 1;
              var d = parseInt(sCreated.substring(6, 8), 10);
              oObj.CreatedAt = new Date(y, m, d);
            } else {
              oObj.CreatedAt = null;
            }
          }

          // Fix High Dates in ValidFrom/ValidTo (e.g. year 2608 or 9999)
          // If year > 2100, clear it or logic as needed. User complained about 2608.
          // Let's set a realistic max year, e.g. 2100.
          if (oObj.ValidFrom && oObj.ValidFrom.getFullYear() > 2100) {
            oObj.ValidFrom = null;
          }
          if (oObj.ValidTo && oObj.ValidTo.getFullYear() > 2100) {
            oObj.ValidTo = null;
          }

          return oObj;
        });



        var sScreenId = this.getOwnerComponent().getModel("screenIdModel").getProperty("/screenId");
        var sFileName = "Quotations.xlsx";
        var oBundle = this.getResourceBundle();

        if (sScreenId) {
          var sKey = sScreenId + "_XLSX";
          sFileName = oBundle.getText(sKey);

          // Fallback checks if key not found (returns key itself)
          if (sFileName === sKey) {
            sFileName = "Quotations.xlsx";
          }
        }

        var oSettings = {
          workbook: {
            columns: aCols,
            hierarchyLevel: "Level"
          },
          dataSource: aData,
          fileName: sFileName,
          worker: false
        };

        var oSheet = new Spreadsheet(oSettings);
        oSheet.build().finally(function () {
          oSheet.destroy();
          sap.ui.core.BusyIndicator.hide();
        });
      },

      _createColumnConfig: function () {
        var aCols = [];

        aCols.push({
          label: this.getResourceBundle().getText("objectIdColumn"),
          property: "ObjectId",
          type: "String"
        });

        aCols.push({
          label: this.getResourceBundle().getText("processTypeTxtColumn"),
          property: "ProcessTypeTxt",
          type: "String"
        });

        aCols.push({
          label: this.getResourceBundle().getText("soldToParty"),
          property: "SoldToPartyList",
          type: "String"
        });

        aCols.push({
          label: this.getResourceBundle().getText("netValue"),
          property: "NetValue",
          type: "Number",
          scale: 2,
          delimiter: true
        });

        aCols.push({
          label: this.getResourceBundle().getText("currency"),
          property: "Currency",
          type: "String"
        });

        aCols.push({
          label: this.getResourceBundle().getText("userStatusColumn"),
          property: "Concatstatuser",
          type: "String"
        });

        aCols.push({
          label: this.getResourceBundle().getText("relatedPerson"),
          property: "ContactPersonList",
          type: "String"
        });

        aCols.push({
          label: this.getResourceBundle().getText("validFromDate"),
          property: "ValidFrom",
          type: "Date",
          format: "dd.mm.yyyy"
        });

        aCols.push({
          label: this.getResourceBundle().getText("validToDate"),
          property: "ValidTo",
          type: "Date",
          format: "dd.mm.yyyy"
        });

        aCols.push({
          label: this.getResourceBundle().getText("createdBy"),
          property: "CreatedBy",
          type: "String"
        });

        aCols.push({
          label: this.getResourceBundle().getText("createdAt"),
          property: "CreatedAt",
          type: "Date",
          format: "dd.mm.yyyy"
        });

        return aCols;
      }
    });
  }
);
