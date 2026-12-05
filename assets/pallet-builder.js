/* Agrumi su bancale (snippets/pallet-builder.liquid): cassette da 10 kg, minimo data-min, data-pallet cassette per
   bancale, sconto a fasce in euro per cassetta (data-tiers "min:centesimi,..."). Tutte le righe vanno al carrello insieme con _box e _bancale. */
if (!customElements.get('pallet-builder')) {
  customElements.define(
    'pallet-builder',
    class PalletBuilder extends HTMLElement {
      connectedCallback() {
        this.min = parseInt(this.dataset.min, 10);
        this.palletSize = parseInt(this.dataset.pallet, 10);
        this.kgPerCrate = parseFloat(this.dataset.kg) || 10;
        this.tiers = this.dataset.tiers
          .split(',')
          .map((t) => t.split(':').map(Number))
          .sort((a, b) => b[0] - a[0]);
        this.items = Array.from(this.querySelectorAll('.box-builder__item')).filter((item) =>
          item.querySelector('.pallet-builder__qty')
        );
        this.submitButton = this.querySelector('[data-submit]');

        this.items.forEach((item) => {
          const input = item.querySelector('.pallet-builder__qty');
          item.querySelectorAll('.box-builder__step').forEach((button) => {
            button.addEventListener('click', () => {
              input.value = Math.max(0, this.qty(item) + parseInt(button.dataset.step, 10));
              this.update();
            });
          });
          input.addEventListener('input', () => this.update());
          input.addEventListener('change', () => {
            input.value = this.qty(item);
            this.update();
          });
        });
        this.submitButton.addEventListener('click', () => this.addToCart());
        this.update();
      }

      qty(item) {
        const value = parseInt(item.querySelector('.pallet-builder__qty').value, 10);
        return Number.isFinite(value) && value > 0 ? Math.min(value, 480) : 0;
      }

      get total() {
        return this.items.reduce((sum, item) => sum + this.qty(item), 0);
      }

      discountFor(crates) {
        const tier = this.tiers.find(([from]) => crates >= from);
        return tier ? tier[1] : 0;
      }

      update() {
        const crates = this.total;
        const off = this.discountFor(crates);
        let fullCents = 0;
        let totalCents = 0;

        this.items.forEach((item) => {
          const qty = this.qty(item);
          const price = parseInt(item.dataset.price, 10);
          fullCents += qty * price;
          // sconto automatico Shopify a importo fisso su ogni cassetta
          const unit = Math.max(price - off, 0);
          totalCents += qty * unit;
          item.querySelector('[data-step="-1"]').disabled = qty === 0;
          item.classList.toggle('box-builder__item--selected', qty > 0);
          item.querySelector('[data-unit]').textContent = this.formatMoney(unit);
          item.querySelector('[data-full]').hidden = !off;
        });

        const pallets = crates ? Math.ceil(crates / this.palletSize) : 0;
        this.querySelector('[data-crates]').textContent = crates;
        this.querySelector('[data-kg]').textContent = crates ? `circa ${Math.round(crates * this.kgPerCrate)}` : '0';
        this.querySelector('[data-pallets]').textContent = `${pallets} ${pallets === 1 ? 'bancale' : 'bancali'}`;
        this.querySelector('[data-total]').textContent = this.formatMoney(totalCents);
        const fullEl = this.querySelector('[data-total-full]');
        fullEl.hidden = !off;
        fullEl.textContent = this.formatMoney(fullCents);

        this.querySelectorAll('.pallet-builder__tiers tr[data-tier]').forEach((row) =>
          row.classList.toggle('is-active', crates >= this.min && parseInt(row.dataset.tier, 10) === off)
        );

        let hint;
        if (crates < this.min) {
          hint = `Mancano ${this.min - crates} cassette per l'ordine minimo`;
        } else {
          const next = this.tiers.filter(([from]) => from > crates).pop();
          const now = off ? `Sconto –${off / 100} € a cassetta` : 'Prezzo pieno';
          hint = next ? `${now} · con altre ${next[0] - crates} cassette passi a –${next[1] / 100} € a cassetta` : now;
        }
        this.querySelector('[data-hint]').textContent = hint;
        const fill = crates ? ((crates - (pallets - 1) * this.palletSize) / this.palletSize) * 100 : 0;
        this.querySelector('.box-builder__bar').style.width = `${Math.min(fill, 100)}%`;
        this.submitButton.disabled = crates < this.min;
      }

      formatMoney(cents) {
        const format = this.dataset.moneyFormat || '{{amount}}';
        const amount = (cents / 100).toFixed(2);
        const [whole, decimals] = amount.split('.');
        return format.replace(/\{\{\s*(\w+)\s*\}\}/, (match, key) => {
          if (key === 'amount_with_comma_separator') return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${decimals}`;
          if (key === 'amount_no_decimals') return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
          if (key === 'amount_no_decimals_with_comma_separator') return whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
          return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${decimals}`;
        });
      }

      async addToCart() {
        if (this.total < this.min) return;
        const properties = { _box: `BANCALE-${Date.now().toString(36).toUpperCase()}`, _bancale: '1' };
        const items = this.items
          .filter((item) => this.qty(item) > 0)
          .map((item) => ({ id: parseInt(item.dataset.variantId, 10), quantity: this.qty(item), properties }));

        const cart = document.querySelector('cart-drawer');
        const body = { items };
        if (cart) {
          body.sections = cart.getSectionsToRender().map((section) => section.id);
          body.sections_url = window.location.pathname;
        }

        const errorEl = this.querySelector('[data-error]');
        errorEl.hidden = true;
        this.submitButton.setAttribute('aria-disabled', 'true');
        this.submitButton.classList.add('loading');
        this.submitButton.querySelector('.loading__spinner').classList.remove('hidden');

        try {
          const response = await fetch(`${window.routes.cart_add_url}.js`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(body),
          });
          const state = await response.json();
          if (!response.ok || state.status) throw new Error(state.description || state.message);

          if (cart && state.sections) {
            cart.classList.remove('is-empty');
            cart.renderContents(state);
          } else {
            window.location = window.routes.cart_url;
          }
          this.items.forEach((item) => (item.querySelector('.pallet-builder__qty').value = 0));
          this.update();
        } catch (error) {
          errorEl.textContent = error.message || 'Non è stato possibile aggiungere il bancale al carrello. Riprova.';
          errorEl.hidden = false;
        } finally {
          this.submitButton.removeAttribute('aria-disabled');
          this.submitButton.classList.remove('loading');
          this.submitButton.querySelector('.loading__spinner').classList.add('hidden');
        }
      }
    }
  );
}
