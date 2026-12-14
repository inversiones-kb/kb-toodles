"use client";

import InputGroupSection from "@/components/forms/InputGroupSection";
import CardTitle from "@/components/home/CardTitle";
import {
  Button,
  Form,
  Input,
  Select,
  SelectItem,
  Spinner,
} from "@heroui/react";
import { IconUserDollar } from "@tabler/icons-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  User,
  UserInput,
  createUserSchema,
} from "@/validations/user.validations";
import useEmployees from "@/hooks/employee/useEmployees";
import { createUser, updateUser } from "@/services/user.service";
import { USER_ROLE_OPTIONS, USER_ROLES } from "@/types/user.types";
import { adminResetPassword, createUserAction } from "@/actions/user.actions";
import { auth } from "@/firebaseConfig";
import UserForm from "@/components/user/UserForm";
import { useDoc } from "@/hooks/useDoc";
import { Provider } from "@/validations/provider.validations";
import { useBranchRouter } from "@/hooks/useBranchRouter";

export default function UpdateUserPage() {
  const router = useBranchRouter();
  const { id } = useParams();

  const { data, isLoading } = useDoc<User>("users", id?.toString());

  const onSubmit = async (data: UserInput) => {
    if (!id) return toast.warning("Usuario no encontrado");

    const res = await updateUser(id.toString(), data);

    if (!res.success) {
      return toast.error(res.message);
    }

    toast.success(res.message);
    return router.push("/dashboard/usuarios");
  };

  const [pass, setPass] = useState("");
  const [again, setAgain] = useState("");
  const [saving, setSaving] = useState(false);
  const changePassword = async () => {
    if (!id) return;
    if (!window.confirm("¿Cambiar la contraseña de este usuario? La anterior deja de servir.")) return;
    setSaving(true);
    const res = await adminResetPassword(id.toString(), pass, await auth.currentUser?.getIdToken());
    setSaving(false);
    if (!res.success) return toast.error(res.error ?? "No se pudo cambiar");
    setPass("");
    setAgain("");
    toast.success("Contraseña cambiada");
  };

  return (
    <main className="flex gap-5 h-full">
      {/* CHART SECTION */}
      <section className="w-full h-full bg-layer-2 rounded-3xl p-3 flex flex-col gap-4">
        <CardTitle Icon={IconUserDollar} title="Actualizar usuario" />

        {isLoading ? <Spinner /> : null}
        {!isLoading && data ? (
          <UserForm initialData={data} onSubmit={onSubmit}>
          <div className="flex w-full flex-col gap-3 rounded-2xl bg-layer-3 p-4">
            <p className="font-medium">Cambiar contraseña</p>
            <Input type="password" label="Contraseña nueva" size="sm" value={pass} onValueChange={setPass} autoComplete="new-password" />
            <Input
              type="password"
              label="Repítela"
              size="sm"
              value={again}
              onValueChange={setAgain}
              autoComplete="new-password"
              isInvalid={again !== "" && again !== pass}
              errorMessage="No coincide"
            />
            <Button color="primary" isLoading={saving} isDisabled={pass.length < 6 || pass !== again} onPress={changePassword}>
              Cambiar contraseña
            </Button>
          </div>
          </UserForm>
        ) : null}
      </section>
    </main>
  );
}
