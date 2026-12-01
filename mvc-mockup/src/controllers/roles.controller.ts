import type { RequestHandler } from "express";
import { authenticatedUser } from "../lib/http/locals.ts";
import { parseListQuery } from "../lib/http/list-query.ts";
import { parseBody } from "../lib/http/validate.ts";
import { negotiateLocale } from "../lib/i18n/locale.ts";
import type { RolesService, UserAccess } from "../services/roles.service.ts";
import {
  assignRolesSchema,
  createRoleSchema,
  roleListSpec,
  updateRoleSchema,
} from "../schemas/role.schemas.ts";

export interface RolesControllerDeps {
  roles: RolesService;
}

function idOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function toUserRoles(access: UserAccess) {
  return { roles: access.roles, permissions: access.permissions };
}

export function createRolesController(deps: RolesControllerDeps) {
  const { roles } = deps;

  /** Catálogo de permisos agrupado por módulo, con el nombre en el idioma de la petición. */
  const listPermissions: RequestHandler = (req, res) => {
    const locale = negotiateLocale(req.get("accept-language"));
    res.json({
      groups: roles.catalog().map((group) => ({
        module: group.module,
        permissions: group.permissions.map(({ key, label }) => ({ key, label: label[locale] })),
      })),
    });
  };

  const list: RequestHandler = async (req, res) => {
    res.json(await roles.list(parseListQuery(req.query, roleListSpec)));
  };

  const get: RequestHandler = async (req, res) => {
    res.json({ role: await roles.get(idOf(req.params.id)) });
  };

  const create: RequestHandler = async (req, res) => {
    const role = await roles.create(parseBody(createRoleSchema, req.body));
    res.status(201).json({ role });
  };

  const update: RequestHandler = async (req, res) => {
    const changes = parseBody(updateRoleSchema, req.body);
    res.json({ role: await roles.update(idOf(req.params.id), changes) });
  };

  const remove: RequestHandler = async (req, res) => {
    await roles.remove(idOf(req.params.id));
    res.status(204).end();
  };

  const getUserRoles: RequestHandler = async (req, res) => {
    res.json(toUserRoles(await roles.userAccessOf(idOf(req.params.id))));
  };

  const setUserRoles: RequestHandler = async (req, res) => {
    const { roleIds } = parseBody(assignRolesSchema, req.body);
    const access = await roles.assignUserRoles({
      actorPublicId: authenticatedUser(res).publicId,
      userPublicId: idOf(req.params.id),
      roleIds,
    });
    res.json(toUserRoles(access));
  };

  return { listPermissions, list, get, create, update, remove, getUserRoles, setUserRoles };
}
