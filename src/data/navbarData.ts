import {
  IconCategory,
  IconListCheck,
  Icon,
  IconCash,
  IconCashRegister,
  IconEye,
  IconInvoice,
  IconNote,
  IconPlus,
  IconUserDollar,
  IconUsersGroup,
  IconCircleDashedCheck,
  IconKey,
  IconHours24,
  IconPackages,
  IconAlertTriangle,
  IconReportMoney,
} from "@tabler/icons-react";

interface NavbarItem extends NavbarSection {
  href: string;
}

interface NavbarSection {
  name: string;
  Icon: Icon;
  items: Omit<NavbarItem, "items" | "mobile">[];
  mobile: boolean;
}

// What a store administrator sees: only the day sheet. The server and the layout enforce it; this only hides the rest.
export const storeAdminNavbar = (data: NavbarSection[], alsoCashier = false): NavbarSection[] => [
  ...data.filter((s) => s.name === "Nómina").map((s) => ({ ...s, items: s.items.filter((i) => i.href.endsWith("/nomina/dia")), mobile: true })),
  // Someone who is also a cashier goes back to their register from here.
  ...(alsoCashier ? [{ name: "Mi caja", Icon: IconCashRegister, items: [{ name: "Ir a mi caja", href: "/cajero", Icon: IconCashRegister }], mobile: true }] : []),
];

// ? First items route must be entry path
export const NAVBAR_DATA: NavbarSection[] = [
  {
    name: "Cuadre de cajas",
    Icon: IconCashRegister,
    items: [
      {
        name: "Ver",
        href: "/dashboard/cuadre-de-cajas",
        Icon: IconEye,
      },
      {
        name: "Diario",
        href: "/dashboard/cuadre-de-cajas/diario",
        Icon: IconHours24,
      },
      /* {
        name: "Crear",
        href: "/dashboard/cuadre-de-cajas/crear",
        Icon: IconPlus,
      }, */
    ],
    mobile: true,
  },
  {
    name: "Inventario",
    Icon: IconPackages,
    items: [
      {
        name: "Ver",
        href: "/dashboard/inventario",
        Icon: IconEye,
      },
      {
        name: "Mínimos",
        href: "/dashboard/minimos",
        Icon: IconAlertTriangle,
      },
      {
        name: "Relaciones",
        href: "/dashboard/relaciones",
        Icon: IconListCheck,
      },
      {
        name: "Grupos",
        href: "/dashboard/grupos",
        Icon: IconCategory,
      },
    ],
    mobile: true,
  },
  {
    name: "Empleados",
    Icon: IconUsersGroup,
    items: [
      {
        name: "Ver",
        href: "/dashboard/empleados",
        Icon: IconEye,
      },
      {
        name: "Crear",
        href: "/dashboard/empleados/crear",
        Icon: IconPlus,
      },
    ],
    mobile: false,
  },
  {
    name: "Nómina",
    Icon: IconCash,
    items: [
      {
        name: "Hoja del día",
        href: "/dashboard/nomina/dia",
        Icon: IconHours24,
      },
      {
        name: "Quincena",
        href: "/dashboard/nomina/quincena",
        Icon: IconReportMoney,
      },
      {
        name: "Sueldos",
        href: "/dashboard/nomina",
        Icon: IconCash,
      },
    ],
    mobile: false,
  },
  {
    name: "Usuarios",
    Icon: IconKey,
    items: [
      {
        name: "Ver",
        href: "/dashboard/usuarios",
        Icon: IconEye,
      },
      {
        name: "Crear",
        href: "/dashboard/usuarios/crear",
        Icon: IconPlus,
      },
    ],
    mobile: false,
  },
  {
    name: "Proveedores",
    Icon: IconUserDollar,
    items: [
      {
        name: "Ver",
        href: "/dashboard/proveedores",
        Icon: IconEye,
      },
      {
        name: "Crear",
        href: "/dashboard/proveedores/crear",
        Icon: IconPlus,
      },
    ],
    mobile: false,
  },
  /* {
    name: "Deudas",
    Icon: IconCash,
    items: [
      {
        name: "Ver",
        href: "/dashboard/deudas",
        Icon: IconEye,
      },
      {
        name: "Crear",
        href: "/dashboard/deudas/crear",
        Icon: IconPlus,
      },
    ],
  }, */
  {
    name: "Pedidos",
    Icon: IconInvoice,
    items: [
      {
        name: "Por pedir",
        href: "/dashboard/por-pedir",
        Icon: IconListCheck,
      },
      {
        name: "Ver pedidos",
        href: "/dashboard/pedidos",
        Icon: IconEye,
      },
    ],
    mobile: true,
  },
  {
    name: "Notas",
    Icon: IconNote,
    items: [
      {
        name: "Ver",
        href: "/dashboard/notas",
        Icon: IconEye,
      },
      {
        name: "Crear",
        href: "/dashboard/notas/crear",
        Icon: IconPlus,
      },
    ],
    mobile: false,
  },
  /*  {
    name: "Auditorias de Inventario",
    Icon: IconCircleDashedCheck,
    items: [
      {
        name: "Ver",
        href: "/dashboard/auditorias-inventario",
        Icon: IconEye,
      },
      {
        name: "Crear",
        href: "/dashboard/auditorias-inventario/crear",
        Icon: IconPlus,
      },
    ],
  }, */
];
